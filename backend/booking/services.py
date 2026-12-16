import secrets
from collections import Counter
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Q, Sum
from django.utils import timezone

from .models import (
    BookingEquipment,
    BookingRequest,
    BookingSlot,
    Court,
    CourtBlock,
    CourtTimeReservation,
    InventoryItem,
    Session,
    SessionRegistration,
    Venue,
)


class BookingRuleError(Exception):
    def __init__(self, code: str, message: str, details: dict):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details


def _slot_query(slots: list[dict]) -> Q:
    query = Q(pk__isnull=True)
    for slot in slots:
        query |= Q(court_id=slot['court_id'], hour=slot['hour'])
    return query


def _money(amount: Decimal) -> str:
    return f'{amount:.2f}'


def create_booking_request(
    *,
    booking_date,
    player_name: str,
    mobile: str,
    slots: list[dict],
    equipment: list[dict],
    expected_total: Decimal | None,
    source: str = BookingRequest.Source.ONLINE,
    status: str = BookingRequest.Status.PENDING,
) -> BookingRequest:
    slot_keys = [(slot['court_id'], slot['hour']) for slot in slots]
    court_ids = sorted({court_id for court_id, _ in slot_keys})
    item_keys = sorted({choice['item'] for choice in equipment})

    try:
        with transaction.atomic():
            courts = list(
                Court.objects.select_for_update()
                .filter(id__in=court_ids, is_active=True)
                .order_by('id')
            )
            courts_by_id = {court.id: court for court in courts}
            if len(courts_by_id) != len(court_ids):
                raise BookingRuleError(
                    'court_unavailable',
                    'One or more selected courts are unavailable.',
                    {},
                )

            items = list(
                InventoryItem.objects.select_for_update()
                .filter(key__in=item_keys)
                .order_by('id')
            )
            items_by_key = {item.key: item for item in items}
            if len(items_by_key) != len(item_keys):
                raise BookingRuleError(
                    'equipment_unavailable',
                    'One or more selected equipment items are unavailable.',
                    {},
                )

            now = timezone.localtime()
            today = timezone.localdate()
            if booking_date < today:
                raise BookingRuleError('date_in_past', 'Choose a future booking date.', {})

            invalid_slots = []
            slot_rates = {}
            for court_id, hour in slot_keys:
                court = courts_by_id[court_id]
                is_weekend = booking_date.weekday() >= 5
                rate = court.weekend_rate if is_weekend else court.weekday_rate
                slot_rates[(court_id, hour)] = rate
                unavailable = (
                    court.operating_mode == Court.OperatingMode.CLOSED
                    or (
                        court.operating_mode == Court.OperatingMode.CUSTOM
                        and not court.opens_at_hour <= hour < court.closes_at_hour
                    )
                    or (booking_date == today and hour <= now.hour)
                )
                if unavailable:
                    invalid_slots.append({'court_id': court_id, 'hour': hour})

            if invalid_slots:
                raise BookingRuleError(
                    'slot_unavailable',
                    'One or more selected court times are closed or in the past.',
                    {'unavailable_slots': invalid_slots},
                )

            conflicts = list(
                CourtTimeReservation.objects.filter(
                    date=booking_date,
                )
                .filter(_slot_query(slots))
                .values('court_id', 'hour')
            )
            if conflicts:
                raise BookingRuleError(
                    'slot_unavailable',
                    'One or more selected court times have already been reserved.',
                    {'unavailable_slots': conflicts},
                )

            venue = Venue.objects.order_by('id').first()
            if venue is None:
                raise BookingRuleError(
                    'venue_not_configured',
                    'The venue has not been configured yet.',
                    {},
                )

            equipment_quote = []
            equipment_total = Decimal('0.00')
            for choice in equipment:
                item = items_by_key[choice['item']]
                if not item.is_available:
                    raise BookingRuleError(
                        'equipment_unavailable',
                        f'{item.name} is not currently available.',
                        {'item': item.key},
                    )

                assigned_slots = choice.get('slots', [])
                if item.unit == InventoryItem.Unit.HOUR:
                    selected_keys = {(slot['court_id'], slot['hour']) for slot in assigned_slots}
                    if not selected_keys or not selected_keys.issubset(set(slot_keys)):
                        raise BookingRuleError(
                            'invalid_equipment_slots',
                            f'Choose one of your booked court times for {item.name}.',
                            {'item': item.key},
                        )
                    quantity_by_hour = Counter(hour for _, hour in selected_keys)
                    for hour, quantity_at_hour in quantity_by_hour.items():
                        reserved = BookingEquipment.objects.filter(
                            item=item,
                            booking__status__in=(
                                BookingRequest.Status.PENDING,
                                BookingRequest.Status.CONFIRMED,
                            ),
                            booking__date=booking_date,
                            slot__hour=hour,
                        ).aggregate(total=Sum('quantity'))['total'] or 0
                        if reserved + quantity_at_hour > item.stock:
                            raise BookingRuleError(
                                'equipment_unavailable',
                                f'{item.name} is already reserved for one or more selected times.',
                                {'item': item.key, 'hour': hour},
                            )
                    quantity = len(assigned_slots)
                    line_total = item.rate * quantity
                else:
                    if assigned_slots:
                        raise BookingRuleError(
                            'invalid_equipment_slots',
                            f'{item.name} is added to the booking, not a court time.',
                            {'item': item.key},
                        )
                    quantity = choice['quantity']
                    reserved = BookingEquipment.objects.filter(
                        item=item,
                        booking__status__in=(
                            BookingRequest.Status.PENDING,
                            BookingRequest.Status.CONFIRMED,
                        ),
                        booking__date=booking_date,
                        slot__isnull=True,
                    ).aggregate(total=Sum('quantity'))['total'] or 0
                    if reserved + quantity > item.stock:
                        raise BookingRuleError(
                            'equipment_unavailable',
                            f'There is not enough {item.name} in stock.',
                            {'item': item.key, 'available': max(item.stock - reserved, 0)},
                        )
                    line_total = item.rate * quantity

                # The bundle is a marker for its included gear (4 paddles, 1 ball pack),
                # which are priced as their own lines, so it adds no separate charge.
                if item.key == 'beginner_bundle':
                    line_total = Decimal('0.00')

                equipment_total += line_total
                equipment_quote.append(
                    {
                        'item': item.key,
                        'quantity': quantity,
                        'unit_rate': _money(Decimal('0.00') if item.key == 'beginner_bundle' else item.rate),
                        'slots': assigned_slots,
                        'subtotal': _money(line_total),
                    }
                )

            court_total = sum(slot_rates.values(), Decimal('0.00'))
            total = court_total + equipment_total
            quote = {
                'date': booking_date.isoformat(),
                'slots': [
                    {
                        'court_id': court_id,
                        'hour': hour,
                        'rate': _money(slot_rates[(court_id, hour)]),
                    }
                    for court_id, hour in slot_keys
                ],
                'equipment': equipment_quote,
                'court_total': _money(court_total),
                'equipment_total': _money(equipment_total),
                'total': _money(total),
            }
            if expected_total is not None and expected_total != total:
                raise BookingRuleError(
                    'quote_changed',
                    'The quote has changed. Review the updated total before submitting.',
                    {'updated_quote': quote},
                )

            reference = f'MPC-{secrets.token_hex(4).upper()}'
            booking = BookingRequest.objects.create(
                reference=reference,
                venue=venue,
                date=booking_date,
                player_name=player_name,
                mobile=mobile,
                quoted_total=total,
                source=source,
                status=status,
            )
            created_slots = [
                BookingSlot.objects.create(
                        booking=booking,
                        court=courts_by_id[court_id],
                        hour=hour,
                        rate=slot_rates[(court_id, hour)],
                    )
                for court_id, hour in slot_keys
            ]
            booking_slots = {
                (slot.court_id, slot.hour): slot
                for slot in created_slots
            }

            equipment_rows = []
            for choice in equipment:
                item = items_by_key[choice['item']]
                if item.unit == InventoryItem.Unit.HOUR:
                    for slot in choice['slots']:
                        equipment_rows.append(
                            BookingEquipment(
                                booking=booking,
                                item=item,
                                slot=booking_slots[(slot['court_id'], slot['hour'])],
                                unit_rate=item.rate,
                            )
                        )
                else:
                    equipment_rows.append(
                        BookingEquipment(
                            booking=booking,
                            item=item,
                            quantity=choice['quantity'],
                            unit_rate=Decimal('0.00') if item.key == 'beginner_bundle' else item.rate,
                        )
                    )
            BookingEquipment.objects.bulk_create(equipment_rows)
            CourtTimeReservation.objects.bulk_create(
                [
                    CourtTimeReservation(
                        court=courts_by_id[court_id],
                        date=booking_date,
                        hour=hour,
                        source_type=CourtTimeReservation.SourceType.BOOKING,
                        source_id=booking.id,
                    )
                    for court_id, hour in slot_keys
                ]
            )
            return booking
    except IntegrityError as error:
        if CourtTimeReservation.objects.filter(date=booking_date).filter(_slot_query(slots)).exists():
            raise BookingRuleError(
                'slot_unavailable',
                'One or more selected court times have already been reserved.',
                {'unavailable_slots': slots},
            ) from error
        raise


def change_booking_status(reference: str, action: str) -> BookingRequest:
    transitions = {
        'confirm': (BookingRequest.Status.PENDING, BookingRequest.Status.CONFIRMED),
        'decline': (BookingRequest.Status.PENDING, BookingRequest.Status.DECLINED),
        'cancel': (BookingRequest.Status.CONFIRMED, BookingRequest.Status.CANCELLED),
    }
    if action not in transitions:
        raise BookingRuleError('invalid_action', 'That booking action is not supported.', {})

    expected_status, next_status = transitions[action]
    with transaction.atomic():
        try:
            booking = BookingRequest.objects.select_for_update().get(reference=reference)
        except BookingRequest.DoesNotExist as error:
            raise BookingRuleError('not_found', 'Booking request not found.', {}) from error

        if booking.status != expected_status:
            raise BookingRuleError(
                'invalid_status',
                f'This booking cannot be {action}ed from its current status.',
                {'status': booking.status},
            )

        court_ids = sorted(set(booking.slots.values_list('court_id', flat=True)))
        list(Court.objects.select_for_update().filter(id__in=court_ids).order_by('id'))
        booking.status = next_status
        booking.save(update_fields=('status', 'updated_at'))
        if next_status in (BookingRequest.Status.DECLINED, BookingRequest.Status.CANCELLED):
            CourtTimeReservation.objects.filter(
                source_type=CourtTimeReservation.SourceType.BOOKING,
                source_id=booking.id,
            ).delete()
        return booking


def staff_change_equipment(
    reference: str, item_key: str, action: str, court_id: int | None = None, hour: int | None = None
) -> BookingRequest:
    if action not in ('add', 'remove'):
        raise BookingRuleError('invalid_action', 'That equipment action is not supported.', {})
    active = (BookingRequest.Status.PENDING, BookingRequest.Status.CONFIRMED)
    with transaction.atomic():
        booking = BookingRequest.objects.select_for_update().filter(reference=reference).first()
        if booking is None:
            raise BookingRuleError('not_found', 'Booking request not found.', {})
        if booking.status not in active:
            raise BookingRuleError(
                'invalid_status', 'Equipment can only change on pending or confirmed bookings.', {}
            )
        item = InventoryItem.objects.select_for_update().filter(key=item_key).first()
        if item is None:
            raise BookingRuleError('not_found', 'Equipment item not found.', {})

        slot = None
        if item.unit == InventoryItem.Unit.HOUR:
            slot = booking.slots.filter(court_id=court_id, hour=hour).first()
            if slot is None:
                raise BookingRuleError(
                    'invalid_equipment_slots',
                    f'Choose one of the booked court times for {item.name}.',
                    {'item': item.key},
                )
        existing = BookingEquipment.objects.filter(booking=booking, item=item, slot=slot).first()

        if action == 'remove':
            if existing is None:
                raise BookingRuleError('not_found', f'{item.name} is not on this booking.', {})
            booking.quoted_total -= existing.unit_rate * existing.quantity
            existing.delete()
        else:
            if existing is not None:
                raise BookingRuleError('already_added', f'{item.name} is already on this booking.', {})
            if not item.is_available:
                raise BookingRuleError(
                    'equipment_unavailable', f'{item.name} is not currently available.', {'item': item.key}
                )
            reserved = BookingEquipment.objects.filter(
                item=item,
                booking__status__in=active,
                booking__date=booking.date,
                **({'slot__hour': slot.hour} if slot else {'slot__isnull': True}),
            ).aggregate(total=Sum('quantity'))['total'] or 0
            if reserved + 1 > item.stock:
                raise BookingRuleError(
                    'equipment_unavailable',
                    f'There is not enough {item.name} in stock.',
                    {'item': item.key, 'available': max(item.stock - reserved, 0)},
                )
            BookingEquipment.objects.create(booking=booking, item=item, slot=slot, unit_rate=item.rate)
            booking.quoted_total += item.rate
        booking.save(update_fields=('quoted_total', 'updated_at'))
        return booking


def staff_set_equipment_handoff(reference: str, item_key: str, handoff: str) -> BookingRequest:
    if handoff not in ('issued', 'returned'):
        raise BookingRuleError('invalid_action', 'Choose issued or returned.', {})
    with transaction.atomic():
        booking = BookingRequest.objects.select_for_update().filter(reference=reference).first()
        if booking is None:
            raise BookingRuleError('not_found', 'Booking request not found.', {})
        updated = BookingEquipment.objects.filter(booking=booking, item__key=item_key).update(
            handoff=handoff
        )
        if updated == 0:
            raise BookingRuleError('not_found', 'That equipment is not on this booking.', {})
        return booking


def reschedule_booking(reference: str, booking_date, slots: list[dict]) -> BookingRequest:
    new_keys = [(slot['court_id'], slot['hour']) for slot in slots]
    with transaction.atomic():
        try:
            booking = BookingRequest.objects.select_for_update().get(reference=reference)
        except BookingRequest.DoesNotExist as error:
            raise BookingRuleError('not_found', 'Booking request not found.', {}) from error
        if booking.status != BookingRequest.Status.CONFIRMED:
            raise BookingRuleError(
                'invalid_status',
                'Only confirmed bookings can be rescheduled.',
                {'status': booking.status},
            )

        old_slots = list(booking.slots.order_by('court_id', 'hour'))
        court_ids = sorted({court_id for court_id, _ in new_keys} | {slot.court_id for slot in old_slots})
        courts_by_id = {
            court.id: court
            for court in Court.objects.select_for_update().filter(id__in=court_ids).order_by('id')
        }
        if any(court_id not in courts_by_id or not courts_by_id[court_id].is_active for court_id, _ in new_keys):
            raise BookingRuleError('court_unavailable', 'One or more selected courts are unavailable.', {})

        now = timezone.localtime()
        today = timezone.localdate()
        if booking_date < today:
            raise BookingRuleError('date_in_past', 'Choose a future booking date.', {})

        rates = {}
        invalid = []
        for court_id, hour in new_keys:
            court = courts_by_id[court_id]
            rates[(court_id, hour)] = (
                court.weekend_rate if booking_date.weekday() >= 5 else court.weekday_rate
            )
            if (
                court.operating_mode == Court.OperatingMode.CLOSED
                or (
                    court.operating_mode == Court.OperatingMode.CUSTOM
                    and not court.opens_at_hour <= hour < court.closes_at_hour
                )
                or (booking_date == today and hour <= now.hour)
            ):
                invalid.append({'court_id': court_id, 'hour': hour})
        if invalid:
            raise BookingRuleError(
                'slot_unavailable',
                'One or more selected court times are closed or in the past.',
                {'unavailable_slots': invalid},
            )

        own = CourtTimeReservation.objects.filter(
            source_type=CourtTimeReservation.SourceType.BOOKING,
            source_id=booking.id,
        )
        conflicts = list(
            CourtTimeReservation.objects.filter(date=booking_date)
            .filter(_slot_query(slots))
            .exclude(pk__in=own.values('pk'))
            .values('court_id', 'hour')
        )
        if conflicts:
            raise BookingRuleError(
                'slot_unavailable',
                'One or more selected court times have already been reserved.',
                {'unavailable_slots': conflicts},
            )

        old_equipment = list(booking.equipment.select_related('item', 'slot'))
        slot_index = {slot.id: index for index, slot in enumerate(old_slots)}
        own.delete()
        booking.slots.all().delete()

        sorted_keys = sorted(new_keys)
        new_slots = [
            BookingSlot.objects.create(
                booking=booking,
                court=courts_by_id[court_id],
                hour=hour,
                rate=rates[(court_id, hour)],
            )
            for court_id, hour in sorted_keys
        ]
        equipment_total = Decimal('0.00')
        seen = set()
        for row in old_equipment:
            if row.slot_id is None:
                equipment_total += row.unit_rate * row.quantity
                continue
            target = new_slots[min(slot_index.get(row.slot_id, 0), len(new_slots) - 1)]
            if (row.item_id, target.id) in seen:
                continue
            seen.add((row.item_id, target.id))
            reserved = BookingEquipment.objects.filter(
                item=row.item,
                booking__status__in=(BookingRequest.Status.PENDING, BookingRequest.Status.CONFIRMED),
                booking__date=booking_date,
                slot__hour=target.hour,
            ).exclude(booking=booking).aggregate(total=Sum('quantity'))['total'] or 0
            if reserved + 1 > row.item.stock:
                raise BookingRuleError(
                    'equipment_unavailable',
                    f'{row.item.name} is already reserved for one or more selected times.',
                    {'item': row.item.key, 'hour': target.hour},
                )
            BookingEquipment.objects.create(
                booking=booking, item=row.item, slot=target, unit_rate=row.unit_rate, handoff=row.handoff
            )
            equipment_total += row.unit_rate

        booking.date = booking_date
        booking.quoted_total = sum(rates.values(), Decimal('0.00')) + equipment_total
        booking.save(update_fields=('date', 'quoted_total', 'updated_at'))
        CourtTimeReservation.objects.bulk_create(
            [
                CourtTimeReservation(
                    court=courts_by_id[court_id],
                    date=booking_date,
                    hour=hour,
                    source_type=CourtTimeReservation.SourceType.BOOKING,
                    source_id=booking.id,
                )
                for court_id, hour in sorted_keys
            ]
        )
        return booking


def create_court_blocks(*, court_id: int, block_date, start_hour: int, end_hour: int, reason: str) -> list[CourtBlock]:
    if not 0 <= start_hour < end_hour <= 24:
        raise BookingRuleError('invalid_block', 'Choose a valid block time range.', {})
    hours = list(range(start_hour, end_hour))
    try:
        with transaction.atomic():
            try:
                court = Court.objects.select_for_update().get(id=court_id, is_active=True)
            except Court.DoesNotExist as error:
                raise BookingRuleError('court_unavailable', 'That court is unavailable.', {}) from error
            conflicts = list(
                CourtTimeReservation.objects.filter(court=court, date=block_date, hour__in=hours)
                .values('court_id', 'hour')
            )
            if conflicts:
                raise BookingRuleError(
                    'slot_unavailable',
                    'The block overlaps an existing booking, session, or block.',
                    {'unavailable_slots': conflicts},
                )
            blocks = [
                CourtBlock.objects.create(court=court, date=block_date, hour=hour, reason=reason)
                for hour in hours
            ]
            CourtTimeReservation.objects.bulk_create(
                [
                    CourtTimeReservation(
                        court=court,
                        date=block_date,
                        hour=block.hour,
                        source_type=CourtTimeReservation.SourceType.BLOCK,
                        source_id=block.id,
                    )
                    for block in blocks
                ]
            )
            return blocks
    except IntegrityError as error:
        raise BookingRuleError(
            'slot_unavailable',
            'The block overlaps an existing booking, session, or block.',
            {},
        ) from error


def delete_court_block(block_id: int) -> None:
    with transaction.atomic():
        deleted, _ = CourtBlock.objects.filter(id=block_id).delete()
        if not deleted:
            raise BookingRuleError('not_found', 'Block not found.', {})
        CourtTimeReservation.objects.filter(
            source_type=CourtTimeReservation.SourceType.BLOCK,
            source_id=block_id,
        ).delete()
