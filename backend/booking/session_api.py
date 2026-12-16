from django.db.models import Prefetch
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Session, SessionRegistration
from .serializers import normalize_mobile
from .services import BookingRuleError
from .session_services import (
    OCCUPYING,
    cancel_session,
    change_registration,
    create_session,
    register_for_session,
    waitlist_position,
)
from .views import booking_rule_error_response

Status = SessionRegistration.Status


def session_queryset():
    return Session.objects.select_related('court').prefetch_related(
        Prefetch('registrations', queryset=SessionRegistration.objects.order_by('created_at', 'id'))
    )


def registration_data(registration: SessionRegistration, position: int | None = None) -> dict:
    return {
        'id': registration.id,
        'reference': registration.reference,
        'player_name': registration.player_name,
        'mobile': registration.mobile,
        'status': registration.status,
        'waitlist_position': position,
        'session_id': registration.session_id,
    }


def session_data(session: Session, *, staff: bool = False) -> dict:
    registrations = list(session.registrations.all())
    occupied = sum(1 for item in registrations if item.status in OCCUPYING)
    waitlisted = [item for item in registrations if item.status == Status.WAITLISTED]
    data = {
        'id': session.id,
        'date': session.date.isoformat(),
        'category': session.category,
        'title': session.title,
        'court_id': session.court_id,
        'court_name': session.court.name,
        'skill_level': session.skill_level,
        'capacity': session.capacity,
        'price': f'{session.price:.2f}',
        'start_hour': session.start_hour,
        'end_hour': session.end_hour,
        'coach': session.coach,
        'description': session.description,
        'spots_remaining': max(session.capacity - occupied, 0),
        'waitlist_count': len(waitlisted),
    }
    if staff:
        positions = {item.id: index + 1 for index, item in enumerate(waitlisted)}
        data['registrations'] = [
            registration_data(item, positions.get(item.id))
            for item in registrations
            if item.status != Status.RELEASED
        ]
    return data


class SessionRegisterSerializer(serializers.Serializer):
    player_name = serializers.CharField(max_length=120, trim_whitespace=True)
    mobile = serializers.CharField(max_length=24, trim_whitespace=True)

    def validate_mobile(self, value: str) -> str:
        normalized = normalize_mobile(value)
        if not 7 <= len(normalized) <= 15:
            raise serializers.ValidationError('Enter a valid mobile number.')
        return normalized


class SessionCreateSerializer(serializers.Serializer):
    date = serializers.DateField()
    court_id = serializers.IntegerField(min_value=1)
    start_hour = serializers.IntegerField(min_value=0, max_value=23)
    end_hour = serializers.IntegerField(min_value=1, max_value=24)
    category = serializers.ChoiceField(choices=Session.Category.choices)
    title = serializers.CharField(max_length=120, trim_whitespace=True)
    skill_level = serializers.ChoiceField(
        choices=['All levels', 'Beginner', 'Intermediate', 'Advanced'], default='All levels'
    )
    capacity = serializers.IntegerField(min_value=1, max_value=100)
    price = serializers.DecimalField(max_digits=9, decimal_places=2, min_value=0)
    coach = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    description = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')

    def validate(self, attrs):
        category = attrs['category']
        coach = attrs.get('coach', '').strip()
        if category == Session.Category.OPEN_PLAY:
            attrs['coach'] = ''
        elif not coach:
            raise serializers.ValidationError({'coach': 'A coach is required for clinics and private lessons.'})
        if category == Session.Category.PRIVATE and attrs['capacity'] != 1:
            raise serializers.ValidationError({'capacity': 'A private lesson has exactly one spot.'})
        return attrs


class PublicSessionListView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        kind = request.query_params.get('kind')
        now = timezone.localtime()
        sessions = session_queryset().filter(
            status=Session.Status.SCHEDULED, date__gte=now.date()
        )
        if kind == 'open_play':
            sessions = sessions.filter(category=Session.Category.OPEN_PLAY)
        elif kind == 'coaching':
            sessions = sessions.exclude(category=Session.Category.OPEN_PLAY)
        upcoming = [
            session
            for session in sessions
            if session.date > now.date() or session.start_hour > now.hour
        ]
        return Response([session_data(session) for session in upcoming])


class SessionRegisterView(APIView):
    permission_classes = (AllowAny,)

    def post(self, request, session_id: int):
        serializer = SessionRegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            registration = register_for_session(
                session_id=session_id,
                player_name=serializer.validated_data['player_name'],
                mobile=serializer.validated_data['mobile'],
            )
        except BookingRuleError as error:
            if error.code == 'not_found':
                return Response({'detail': error.message}, status=status.HTTP_404_NOT_FOUND)
            return booking_rule_error_response(error)
        return Response(
            registration_data(registration, waitlist_position(registration)),
            status=status.HTTP_201_CREATED,
        )


class SessionLookupView(APIView):
    permission_classes = (AllowAny,)

    def post(self, request):
        reference = str(request.data.get('reference', '')).strip().upper()
        mobile = normalize_mobile(str(request.data.get('mobile', '')))
        registration = (
            SessionRegistration.objects.select_related('session', 'session__court')
            .filter(reference=reference, mobile=mobile)
            .first()
        )
        if registration is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        session = registration.session
        data = registration_data(registration, waitlist_position(registration))
        data.update(
            {
                'session_title': session.title,
                'category': session.category,
                'date': session.date.isoformat(),
                'court_name': session.court.name,
                'start_hour': session.start_hour,
                'end_hour': session.end_hour,
                'price': f'{session.price:.2f}',
            }
        )
        return Response(data)


class StaffSessionListCreateView(APIView):
    permission_classes = (IsAdminUser,)

    def get(self, request):
        sessions = session_queryset().filter(status=Session.Status.SCHEDULED)
        date_value = request.query_params.get('date')
        if date_value:
            session_date = parse_date(date_value)
            if session_date is None:
                return Response(
                    {'date': 'Use a valid YYYY-MM-DD date.'}, status=status.HTTP_400_BAD_REQUEST
                )
            sessions = sessions.filter(date=session_date)
        return Response([session_data(session, staff=True) for session in sessions])

    def post(self, request):
        serializer = SessionCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            session = create_session(**serializer.validated_data)
        except BookingRuleError as error:
            return booking_rule_error_response(error)
        return Response(
            session_data(session_queryset().get(id=session.id), staff=True),
            status=status.HTTP_201_CREATED,
        )


class StaffSessionDeleteView(APIView):
    permission_classes = (IsAdminUser,)

    def delete(self, request, session_id: int):
        try:
            cancel_session(session_id)
        except BookingRuleError as error:
            return Response({'detail': error.message}, status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)


class StaffRegistrationActionView(APIView):
    permission_classes = (IsAdminUser,)

    def post(self, request, registration_id: int, action: str):
        try:
            registration = change_registration(registration_id, action)
        except BookingRuleError as error:
            if error.code == 'not_found':
                return Response({'detail': error.message}, status=status.HTTP_404_NOT_FOUND)
            return booking_rule_error_response(error)
        session = session_queryset().get(id=registration.session_id)
        return Response(session_data(session, staff=True))
