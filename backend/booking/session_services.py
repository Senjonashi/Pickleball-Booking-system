from django.db import IntegrityError, transaction
from django.utils import timezone

from .models import (
    Court,
    CourtTimeReservation,
    Session,
    SessionRegistration,
    Venue,
)
from .services import BookingRuleError

Status = SessionRegistration.Status

# Registrations that hold one of the session's spots.
OCCUPYING = (Status.REQUESTED, Status.CONFIRMED, Status.CHECKED_IN)
ACTIVE = OCCUPYING + (Status.WAITLISTED,)

REFERENCE_PREFIX = {
    Session.Category.OPEN_PLAY: 'OP',
    Session.Category.CLINIC: 'CO',
    Session.Category.PRIVATE: 'CO',
}


def occupied_count(session: Session) -> int:
    return session.registrations.filter(status__in=OCCUPYING).count()


def create_session(
    *,
    date,
    court_id: int,
    start_hour: int,
    end_hour: int,
    category: str,
    title: str,
    skill_level: str,
    capacity: int,
    price,
    coach: str = '',
    description: str = '',
) -> Session:
    if end_hour <= start_hour:
        raise BookingRuleError('invalid_hours', 'The end time must be later than the start time.', {})
    hours = list(range(start_hour, end_hour))
    try:
        with transaction.atomic():
            try:
                court = Court.objects.select_for_update().get(id=court_id, is_active=True)
            except Court.DoesNotExist as error:
                raise BookingRuleError('court_unavailable', 'That court is unavailable.', {}) from error
            if date < timezone.localdate():
                raise BookingRuleError('date_in_past', 'Choose a future session date.', {})
            if court.operating_mode == Court.OperatingMode.CLOSED or (
                court.operating_mode == Court.OperatingMode.CUSTOM
                and not (court.opens_at_hour <= start_hour and end_hour <= court.closes_at_hour)
            ):
                raise BookingRuleError(
                    'slot_unavailable',
                    'The court is closed during part of that session.',
                    {'unavailable_slots': [{'court_id': court.id, 'hour': hour} for hour in hours]},
                )
            conflicts = list(
                CourtTimeReservation.objects.filter(court=court, date=date, hour__in=hours)
                .values('court_id', 'hour')
            )
            if conflicts:
                raise BookingRuleError(
                    'slot_unavailable',
                    'The session overlaps an existing booking, session, or block.',
                    {'unavailable_slots': conflicts},
                )
            venue = Venue.objects.order_by('id').first()
            if venue is None:
                raise BookingRuleError('venue_not_configured', 'The venue has not been configured yet.', {})
            session = Session.objects.create(
                venue=venue,
                court=court,
                date=date,
                start_hour=start_hour,
                end_hour=end_hour,
                category=category,
                title=title,
                skill_level=skill_level,
                capacity=capacity,
                price=price,
                coach=coach,
                description=description,
            )
            CourtTimeReservation.objects.bulk_create(
                [
                    CourtTimeReservation(
                        court=court,
                        date=date,
                        hour=hour,
                        source_type=CourtTimeReservation.SourceType.SESSION,
                        source_id=session.id,
                    )
                    for hour in hours
                ]
            )
            return session
    except IntegrityError as error:
        raise BookingRuleError(
            'slot_unavailable',
            'The session overlaps an existing booking, session, or block.',
            {},
        ) from error


def cancel_session(session_id: int) -> None:
    with transaction.atomic():
        try:
            session = Session.objects.select_for_update().get(id=session_id)
        except Session.DoesNotExist as error:
            raise BookingRuleError('not_found', 'Session not found.', {}) from error
        session.status = Session.Status.CANCELLED
        session.save(update_fields=('status',))
        session.registrations.filter(status__in=ACTIVE).update(status=Status.RELEASED)
        CourtTimeReservation.objects.filter(
            source_type=CourtTimeReservation.SourceType.SESSION,
            source_id=session.id,
        ).delete()


def register_for_session(*, session_id: int, player_name: str, mobile: str) -> SessionRegistration:
    with transaction.atomic():
        try:
            session = Session.objects.select_for_update().get(
                id=session_id, status=Session.Status.SCHEDULED
            )
        except Session.DoesNotExist as error:
            raise BookingRuleError('not_found', 'Session not found.', {}) from error

        now = timezone.localtime()
        if session.date < now.date() or (session.date == now.date() and session.start_hour <= now.hour):
            raise BookingRuleError('session_started', 'This session has already started.', {})

        if session.registrations.filter(mobile=mobile, status__in=ACTIVE).exists():
            raise BookingRuleError(
                'duplicate_registration',
                'This mobile number is already registered for this session.',
                {},
            )

        has_space = occupied_count(session) < session.capacity
        registration = SessionRegistration.objects.create(
            session=session,
            reference=f'TMP-{timezone.now().timestamp()}',
            player_name=player_name,
            mobile=mobile,
            status=Status.REQUESTED if has_space else Status.WAITLISTED,
        )
        registration.reference = f'MPC-{REFERENCE_PREFIX[session.category]}-{registration.id:04d}'
        registration.save(update_fields=('reference',))
        return registration


def waitlist_position(registration: SessionRegistration) -> int | None:
    if registration.status != Status.WAITLISTED:
        return None
    ahead = registration.session.registrations.filter(
        status=Status.WAITLISTED, created_at__lt=registration.created_at
    ).count()
    return ahead + 1


def change_registration(registration_id: int, action: str) -> SessionRegistration:
    transitions = {
        'confirm': ((Status.REQUESTED,), Status.CONFIRMED),
        'check_in': ((Status.REQUESTED, Status.CONFIRMED), Status.CHECKED_IN),
        'undo_check_in': ((Status.CHECKED_IN,), Status.CONFIRMED),
        'decline': ((Status.REQUESTED,), Status.DECLINED),
        'release': (ACTIVE, Status.CANCELLED),
        'promote': ((Status.WAITLISTED,), Status.CONFIRMED),
    }
    if action not in transitions:
        raise BookingRuleError('invalid_action', 'That registration action is not supported.', {})
    allowed, next_status = transitions[action]

    with transaction.atomic():
        try:
            registration = SessionRegistration.objects.get(id=registration_id)
            session = Session.objects.select_for_update().get(id=registration.session_id)
            registration = SessionRegistration.objects.select_for_update().get(id=registration_id)
        except (SessionRegistration.DoesNotExist, Session.DoesNotExist) as error:
            raise BookingRuleError('not_found', 'Registration not found.', {}) from error

        if registration.status not in allowed:
            raise BookingRuleError(
                'invalid_status',
                f'This registration cannot be changed with "{action}" from its current status.',
                {'status': registration.status},
            )
        if action == 'promote' and occupied_count(session) >= session.capacity:
            raise BookingRuleError(
                'session_full',
                'There is no free spot yet. Release a spot before promoting from the waitlist.',
                {},
            )
        registration.status = next_status
        registration.save(update_fields=('status', 'updated_at'))
        return registration
