from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Prefetch, Sum
from django.http import Http404
from django.contrib.auth import authenticate, login, logout
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    BookingEquipment,
    BookingPayment,
    BookingRequest,
    BookingSlot,
    Court,
    CourtBlock,
    CourtTimeReservation,
    InventoryItem,
    Venue,
)
from .serializers import (
    BookingLookupSerializer,
    BookingRequestCreateSerializer,
    BookingRequestReadSerializer,
    CourtBlockCreateSerializer,
    CourtBlockReadSerializer,
    CourtReadSerializer,
    InventoryItemReadSerializer,
    StaffBookingCreateSerializer,
    StaffLoginSerializer,
    StaffRescheduleSerializer,
    VenueReadSerializer,
)
from .services import (
    BookingRuleError,
    change_booking_status,
    create_booking_request,
    create_court_blocks,
    delete_court_block,
    reschedule_booking,
    staff_change_equipment,
    staff_set_equipment_handoff,
)


def booking_queryset():
    return BookingRequest.objects.select_related('venue').prefetch_related(
        'payments',
        Prefetch('slots', queryset=BookingSlot.objects.select_related('court')),
        Prefetch(
            'equipment',
            queryset=BookingEquipment.objects.select_related('item', 'slot__court'),
        ),
    )


def booking_rule_error_response(error: BookingRuleError) -> Response:
    response_status = (
        status.HTTP_400_BAD_REQUEST
        if error.code in {'date_in_past', 'invalid_action'}
        else status.HTTP_409_CONFLICT
    )
    return Response(
        {'code': error.code, 'detail': error.message, **error.details},
        status=response_status,
    )


class HealthView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        return Response({'status': 'ok'})


class StaffCsrfView(APIView):
    permission_classes = (AllowAny,)

    @method_decorator(ensure_csrf_cookie)
    def get(self, request):
        return Response({'detail': 'CSRF cookie set.'})


@method_decorator(csrf_protect, name='dispatch')
class StaffLoginView(APIView):
    permission_classes = (AllowAny,)

    def post(self, request):
        serializer = StaffLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(
            request,
            username=serializer.validated_data['username'],
            password=serializer.validated_data['password'],
        )
        if user is None or not user.is_staff:
            return Response(
                {'detail': 'Invalid staff credentials.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        login(request, user)
        return Response({'is_authenticated': True, 'username': user.get_username()})


class StaffSessionView(APIView):
    permission_classes = (IsAdminUser,)

    def get(self, request):
        return Response({'is_authenticated': True, 'username': request.user.get_username()})


class StaffLogoutView(APIView):
    permission_classes = (IsAdminUser,)

    def post(self, request):
        logout(request)
        return Response({'is_authenticated': False})


class VenueView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        venue = Venue.objects.order_by('id').first()
        if venue is None:
            raise Http404('Venue has not been configured.')
        return Response(VenueReadSerializer(venue).data)


class CourtAvailabilityView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        date_value = request.query_params.get('date')
        booking_date = parse_date(date_value) if date_value else timezone.localdate()
        if booking_date is None:
            return Response(
                {'date': 'Use a valid YYYY-MM-DD date.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        courts = list(Court.objects.filter(is_active=True).order_by('id'))
        reservations = list(
            CourtTimeReservation.objects.filter(court__in=courts, date=booking_date)
        )
        pending_booking_ids = {
            reservation.source_id
            for reservation in reservations
            if reservation.source_type == CourtTimeReservation.SourceType.BOOKING
        }
        pending_ids = set(
            BookingRequest.objects.filter(
                id__in=pending_booking_ids,
                status=BookingRequest.Status.PENDING,
            ).values_list('id', flat=True)
        )
        reservation_status = {
            (reservation.court_id, reservation.hour): (
                'closed'
                if reservation.source_type == CourtTimeReservation.SourceType.BLOCK
                else 'pending'
                if reservation.source_type == CourtTimeReservation.SourceType.BOOKING
                and reservation.source_id in pending_ids
                else 'booked'
            )
            for reservation in reservations
        }
        today = timezone.localdate()
        current_hour = timezone.localtime().hour

        results = []
        for court in courts:
            court_data = CourtReadSerializer(court).data
            rate = (
                court.weekend_rate if booking_date.weekday() >= 5 else court.weekday_rate
            )
            court_data['rate'] = f'{rate:.2f}'
            court_data['slots'] = []
            for hour in range(24):
                if (court.id, hour) in reservation_status:
                    slot_status = reservation_status[(court.id, hour)]
                elif (
                    court.operating_mode == Court.OperatingMode.CLOSED
                    or (
                        court.operating_mode == Court.OperatingMode.CUSTOM
                        and not court.opens_at_hour <= hour < court.closes_at_hour
                    )
                    or (booking_date < today)
                    or (booking_date == today and hour <= current_hour)
                ):
                    slot_status = 'closed'
                else:
                    slot_status = 'available'
                court_data['slots'].append({'hour': hour, 'status': slot_status})
            results.append(court_data)
        return Response({'date': booking_date, 'courts': results})


class InventoryView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        items = InventoryItem.objects.filter(is_available=True).order_by('id')
        return Response(InventoryItemReadSerializer(items, many=True).data)


class BookingRequestCreateView(APIView):
    permission_classes = (AllowAny,)

    def post(self, request):
        serializer = BookingRequestCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            booking = create_booking_request(
                booking_date=data['date'],
                player_name=data['player_name'],
                mobile=data['mobile'],
                slots=data['slots'],
                equipment=data['equipment'],
                expected_total=data['quoted_total'],
            )
        except BookingRuleError as error:
            return booking_rule_error_response(error)
        return Response(
            BookingRequestReadSerializer(booking_queryset().get(id=booking.id)).data,
            status=status.HTTP_201_CREATED,
        )


class BookingRequestLookupView(APIView):
    permission_classes = (AllowAny,)

    def post(self, request):
        serializer = BookingLookupSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        booking = booking_queryset().filter(
            reference__iexact=serializer.validated_data['reference'],
            mobile=serializer.validated_data['mobile'],
        ).first()
        if booking is None:
            return Response(
                {'detail': 'Booking request not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(BookingRequestReadSerializer(booking).data)


class StaffBookingListView(APIView):
    permission_classes = (IsAdminUser,)

    def get(self, request):
        bookings = booking_queryset()
        status_value = request.query_params.get('status')
        if status_value:
            bookings = bookings.filter(status=status_value)
        date_value = request.query_params.get('date')
        if date_value:
            booking_date = parse_date(date_value)
            if booking_date is None:
                return Response(
                    {'date': 'Use a valid YYYY-MM-DD date.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            bookings = bookings.filter(date=booking_date)
        return Response(BookingRequestReadSerializer(bookings, many=True).data)


class StaffBookingActionView(APIView):
    permission_classes = (IsAdminUser,)

    def post(self, request, reference: str, action: str):
        try:
            booking = change_booking_status(reference, action)
        except BookingRuleError as error:
            if error.code == 'not_found':
                return Response({'detail': error.message}, status=status.HTTP_404_NOT_FOUND)
            return booking_rule_error_response(error)
        booking = booking_queryset().get(id=booking.id)
        return Response(BookingRequestReadSerializer(booking).data)


class StaffBookingPaymentView(APIView):
    permission_classes = (IsAdminUser,)

    def post(self, request, reference: str):
        try:
            amount = Decimal(str(request.data.get('amount', '')))
        except InvalidOperation:
            amount = Decimal('0')
        method = request.data.get('method')
        note = str(request.data.get('note', ''))[:120]
        if amount <= 0 or amount != amount.quantize(Decimal('0.01')):
            return Response({'detail': 'Enter a valid payment amount.'}, status=status.HTTP_400_BAD_REQUEST)
        if method not in BookingPayment.Method.values:
            return Response({'detail': 'Choose a payment method.'}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            booking = BookingRequest.objects.select_for_update().filter(reference=reference).first()
            if booking is None:
                return Response({'detail': 'Booking not found.'}, status=status.HTTP_404_NOT_FOUND)
            if booking.status != BookingRequest.Status.CONFIRMED:
                return Response(
                    {'code': 'not_confirmed', 'detail': 'Payments can only be recorded for confirmed bookings.'},
                    status=status.HTTP_409_CONFLICT,
                )
            paid = booking.payments.aggregate(total=Sum('amount'))['total'] or Decimal('0')
            if paid + amount > booking.quoted_total:
                return Response(
                    {'code': 'exceeds_balance', 'detail': 'Amount cannot exceed the balance due.'},
                    status=status.HTTP_409_CONFLICT,
                )
            BookingPayment.objects.create(booking=booking, method=method, amount=amount, note=note)
        return Response(BookingRequestReadSerializer(booking_queryset().get(id=booking.id)).data)


class StaffBookingCheckInView(APIView):
    permission_classes = (IsAdminUser,)

    def post(self, request, reference: str):
        checked_in = bool(request.data.get('checked_in', True))
        with transaction.atomic():
            booking = BookingRequest.objects.select_for_update().filter(reference=reference).first()
            if booking is None:
                return Response({'detail': 'Booking not found.'}, status=status.HTTP_404_NOT_FOUND)
            if booking.status != BookingRequest.Status.CONFIRMED:
                return Response(
                    {'code': 'not_confirmed', 'detail': 'Only confirmed bookings can be checked in.'},
                    status=status.HTTP_409_CONFLICT,
                )
            booking.checked_in_at = timezone.now() if checked_in else None
            booking.save(update_fields=('checked_in_at', 'updated_at'))
        return Response(BookingRequestReadSerializer(booking_queryset().get(id=booking.id)).data)


class StaffBookingEquipmentView(APIView):
    permission_classes = (IsAdminUser,)

    def post(self, request, reference: str):
        try:
            if 'handoff' in request.data:
                booking = staff_set_equipment_handoff(
                    reference, str(request.data.get('item', '')), str(request.data['handoff'])
                )
            else:
                booking = staff_change_equipment(
                    reference,
                    str(request.data.get('item', '')),
                    str(request.data.get('action', '')),
                    request.data.get('court_id'),
                    request.data.get('hour'),
                )
        except BookingRuleError as error:
            if error.code == 'not_found':
                return Response({'detail': error.message}, status=status.HTTP_404_NOT_FOUND)
            return booking_rule_error_response(error)
        return Response(BookingRequestReadSerializer(booking_queryset().get(id=booking.id)).data)


class StaffBookingRescheduleView(APIView):
    permission_classes = (IsAdminUser,)

    def post(self, request, reference: str):
        serializer = StaffRescheduleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            booking = reschedule_booking(reference, data['date'], data['slots'])
        except BookingRuleError as error:
            if error.code == 'not_found':
                return Response({'detail': error.message}, status=status.HTTP_404_NOT_FOUND)
            return booking_rule_error_response(error)
        return Response(BookingRequestReadSerializer(booking_queryset().get(id=booking.id)).data)


class StaffBookingCreateView(APIView):
    permission_classes = (IsAdminUser,)

    def post(self, request):
        serializer = StaffBookingCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            booking = create_booking_request(
                booking_date=data['date'],
                player_name=data['player_name'],
                mobile=data['mobile'],
                slots=data['slots'],
                equipment=[],
                expected_total=None,
                source=data['source'],
                status=BookingRequest.Status.CONFIRMED,
            )
        except BookingRuleError as error:
            return booking_rule_error_response(error)
        return Response(
            BookingRequestReadSerializer(booking_queryset().get(id=booking.id)).data,
            status=status.HTTP_201_CREATED,
        )


class StaffBlockListCreateView(APIView):
    permission_classes = (IsAdminUser,)

    def get(self, request):
        blocks = CourtBlock.objects.all()
        date_value = request.query_params.get('date')
        if date_value:
            block_date = parse_date(date_value)
            if block_date is None:
                return Response(
                    {'date': 'Use a valid YYYY-MM-DD date.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            blocks = blocks.filter(date=block_date)
        return Response(CourtBlockReadSerializer(blocks, many=True).data)

    def post(self, request):
        serializer = CourtBlockCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            blocks = create_court_blocks(
                court_id=data['court_id'],
                block_date=data['date'],
                start_hour=data['start_hour'],
                end_hour=data['end_hour'],
                reason=data['reason'],
            )
        except BookingRuleError as error:
            return booking_rule_error_response(error)
        return Response(
            CourtBlockReadSerializer(blocks, many=True).data,
            status=status.HTTP_201_CREATED,
        )


class StaffBlockDeleteView(APIView):
    permission_classes = (IsAdminUser,)

    def delete(self, request, block_id: int):
        try:
            delete_court_block(block_id)
        except BookingRuleError as error:
            return Response({'detail': error.message}, status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)
