from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from .models import (
    BookingRequest,
    Court,
    CourtBlock,
    CourtTimeReservation,
    InventoryItem,
    Venue,
)


class BookingRequestApiTests(APITestCase):
    def setUp(self):
        self.venue = Venue.objects.create(
            name='Mactan Pickleball Club',
            location='Lapu-Lapu City, Cebu',
        )
        self.court_one = Court.objects.create(
            venue=self.venue,
            name='Court 1',
            weekday_rate='400.00',
            weekend_rate='450.00',
        )
        self.court_two = Court.objects.create(
            venue=self.venue,
            name='Court 2',
            weekday_rate='400.00',
            weekend_rate='500.00',
        )
        InventoryItem.objects.create(
            key='paddles',
            name='Rental paddle',
            unit=InventoryItem.Unit.BOOKING,
            rate='80.00',
            stock=1,
        )
        InventoryItem.objects.create(
            key='training_kit',
            name='Training kit',
            unit=InventoryItem.Unit.HOUR,
            rate='150.00',
            stock=1,
        )
        self.booking_date = timezone.localdate() + timedelta(days=1)
        while self.booking_date.weekday() >= 5:
            self.booking_date += timedelta(days=1)
        self.create_url = reverse('booking-request-create')

    def payload(self, *, slots=None, equipment=None, quoted_total='400.00'):
        return {
            'date': self.booking_date.isoformat(),
            'player_name': 'Alex Player',
            'mobile': '+63 918 555 0142',
            'slots': slots or [{'court_id': self.court_one.id, 'hour': 10}],
            'equipment': equipment or [],
            'quoted_total': quoted_total,
        }

    def test_create_saves_quote_and_reserves_all_selected_court_hours(self):
        response = self.client.post(
            self.create_url,
            self.payload(
                slots=[
                    {'court_id': self.court_one.id, 'hour': 10},
                    {'court_id': self.court_two.id, 'hour': 11},
                ],
                equipment=[{'item': 'paddles', 'quantity': 1}],
                quoted_total='880.00',
            ),
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['quoted_total'], '880.00')
        self.assertEqual(response.data['status'], BookingRequest.Status.PENDING)
        self.assertEqual(len(response.data['slots']), 2)
        self.assertEqual(CourtTimeReservation.objects.count(), 2)

    def test_beginner_bundle_adds_no_charge_beyond_its_gear(self):
        InventoryItem.objects.filter(key='paddles').update(stock=8)
        InventoryItem.objects.create(
            key='ball_packs', name='Ball pack', unit=InventoryItem.Unit.PACK, rate='150.00', stock=12
        )
        InventoryItem.objects.create(
            key='beginner_bundle',
            name='Beginner bundle',
            unit=InventoryItem.Unit.BOOKING,
            rate='470.00',
            stock=8,
        )
        response = self.client.post(
            self.create_url,
            self.payload(
                equipment=[
                    {'item': 'beginner_bundle', 'quantity': 1},
                    {'item': 'paddles', 'quantity': 4},
                    {'item': 'ball_packs', 'quantity': 1},
                ],
                quoted_total='870.00',
            ),
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['quoted_total'], '870.00')

    def test_court_availability_returns_rates_and_pending_slot_status(self):
        created = self.client.post(self.create_url, self.payload(), format='json')
        self.assertEqual(created.status_code, status.HTTP_201_CREATED)

        response = self.client.get(
            reverse('courts'),
            {'date': self.booking_date.isoformat()},
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        court = next(
            court for court in response.data['courts'] if court['id'] == self.court_one.id
        )
        self.assertEqual(court['rate'], '400.00')
        self.assertEqual(court['slots'][10]['status'], 'pending')

    def test_stale_quote_returns_updated_price_without_saving_anything(self):
        response = self.client.post(
            self.create_url,
            self.payload(quoted_total='350.00'),
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(response.data['code'], 'quote_changed')
        self.assertEqual(response.data['updated_quote']['total'], '400.00')
        self.assertEqual(BookingRequest.objects.count(), 0)
        self.assertEqual(CourtTimeReservation.objects.count(), 0)

    def test_one_conflicting_slot_rejects_the_whole_multi_slot_request(self):
        first_response = self.client.post(
            self.create_url,
            self.payload(),
            format='json',
        )
        self.assertEqual(first_response.status_code, status.HTTP_201_CREATED)

        response = self.client.post(
            self.create_url,
            self.payload(
                slots=[
                    {'court_id': self.court_one.id, 'hour': 10},
                    {'court_id': self.court_two.id, 'hour': 11},
                ],
                quoted_total='800.00',
            ),
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(response.data['code'], 'slot_unavailable')
        self.assertEqual(BookingRequest.objects.count(), 1)
        self.assertEqual(CourtTimeReservation.objects.count(), 1)

    def test_lookup_requires_matching_reference_and_mobile(self):
        created = self.client.post(self.create_url, self.payload(), format='json')
        lookup_url = reverse('booking-request-lookup')

        response = self.client.post(
            lookup_url,
            {'reference': created.data['reference'], 'mobile': '09180000000'},
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(response.data, {'detail': 'Booking request not found.'})

    def test_hourly_equipment_stock_is_shared_across_courts(self):
        first = self.client.post(
            self.create_url,
            self.payload(
                equipment=[
                    {
                        'item': 'training_kit',
                        'slots': [{'court_id': self.court_one.id, 'hour': 10}],
                    }
                ],
                quoted_total='550.00',
            ),
            format='json',
        )
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)

        response = self.client.post(
            self.create_url,
            self.payload(
                slots=[{'court_id': self.court_two.id, 'hour': 10}],
                equipment=[
                    {
                        'item': 'training_kit',
                        'slots': [{'court_id': self.court_two.id, 'hour': 10}],
                    }
                ],
                quoted_total='550.00',
            ),
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(response.data['code'], 'equipment_unavailable')
        self.assertEqual(BookingRequest.objects.count(), 1)

    def test_staff_login_requires_csrf_and_staff_account(self):
        staff_user = get_user_model().objects.create_user(
            username='staff-login',
            password='test-password',
            is_staff=True,
        )
        client = APIClient(enforce_csrf_checks=True)
        csrf_url = reverse('staff-csrf')
        login_url = reverse('staff-login')

        csrf_response = client.get(csrf_url)
        self.assertEqual(csrf_response.status_code, status.HTTP_200_OK)
        token = client.cookies['csrftoken'].value
        denied = client.post(
            login_url,
            {'username': staff_user.username, 'password': 'test-password'},
            format='json',
        )
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)

        logged_in = client.post(
            login_url,
            {'username': staff_user.username, 'password': 'test-password'},
            format='json',
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(logged_in.status_code, status.HTTP_200_OK)
        self.assertTrue(logged_in.data['is_authenticated'])

    def test_staff_actions_require_staff_and_release_slots_when_cancelled(self):
        created = self.client.post(self.create_url, self.payload(), format='json')
        reference = created.data['reference']
        action_url = reverse(
            'staff-booking-action',
            kwargs={'reference': reference, 'action': 'confirm'},
        )
        denied = self.client.post(action_url, {}, format='json')
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)

        staff_user = get_user_model().objects.create_user(
            username='staff',
            password='test-password',
            is_staff=True,
        )
        self.client.force_authenticate(user=staff_user)
        confirmed = self.client.post(action_url, {}, format='json')
        self.assertEqual(confirmed.status_code, status.HTTP_200_OK)
        self.assertEqual(confirmed.data['status'], BookingRequest.Status.CONFIRMED)

        cancel_url = reverse(
            'staff-booking-action',
            kwargs={'reference': reference, 'action': 'cancel'},
        )
        cancelled = self.client.post(cancel_url, {}, format='json')

        self.assertEqual(cancelled.status_code, status.HTTP_200_OK)
        self.assertEqual(cancelled.data['status'], BookingRequest.Status.CANCELLED)
        self.assertEqual(CourtTimeReservation.objects.count(), 0)

    def test_staff_records_payments_up_to_the_balance_due(self):
        created = self.client.post(self.create_url, self.payload(), format='json')
        reference = created.data['reference']
        total = Decimal(created.data['quoted_total'])
        pay_url = reverse('staff-booking-payment', kwargs={'reference': reference})
        staff_user = get_user_model().objects.create_user(
            username='staff', password='test-password', is_staff=True
        )
        self.client.force_authenticate(user=staff_user)

        pending = self.client.post(pay_url, {'method': 'cash', 'amount': '10'}, format='json')
        self.assertEqual(pending.status_code, status.HTTP_409_CONFLICT)

        self.client.post(
            reverse('staff-booking-action', kwargs={'reference': reference, 'action': 'confirm'}),
            {},
            format='json',
        )
        part = self.client.post(pay_url, {'method': 'gcash', 'amount': '100.00'}, format='json')
        self.assertEqual(part.status_code, status.HTTP_200_OK)
        self.assertEqual(len(part.data['payments']), 1)

        over = self.client.post(
            pay_url, {'method': 'cash', 'amount': str(total)}, format='json'
        )
        self.assertEqual(over.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(over.data['code'], 'exceeds_balance')

        rest = self.client.post(
            pay_url, {'method': 'cash', 'amount': str(total - Decimal('100'))}, format='json'
        )
        self.assertEqual(rest.status_code, status.HTTP_200_OK)
        self.assertEqual(len(rest.data['payments']), 2)

        check_url = reverse('staff-booking-check-in', kwargs={'reference': reference})
        checked = self.client.post(check_url, {'checked_in': True}, format='json')
        self.assertIsNotNone(checked.data['checked_in_at'])
        undone = self.client.post(check_url, {'checked_in': False}, format='json')
        self.assertIsNone(undone.data['checked_in_at'])

    def test_staff_edits_equipment_and_handoff_on_a_booking(self):
        created = self.client.post(self.create_url, self.payload(), format='json')
        reference = created.data['reference']
        url = reverse('staff-booking-equipment', kwargs={'reference': reference})
        denied = self.client.post(url, {'item': 'paddles', 'action': 'add'}, format='json')
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)

        staff_user = get_user_model().objects.create_user(
            username='staff', password='test-password', is_staff=True
        )
        self.client.force_authenticate(user=staff_user)
        added = self.client.post(url, {'item': 'paddles', 'action': 'add'}, format='json')
        self.assertEqual(added.status_code, status.HTTP_200_OK)
        self.assertEqual(added.data['quoted_total'], '480.00')
        again = self.client.post(url, {'item': 'paddles', 'action': 'add'}, format='json')
        self.assertEqual(again.status_code, status.HTTP_409_CONFLICT)

        kit = {'item': 'training_kit', 'court_id': self.court_one.id, 'hour': 10}
        with_kit = self.client.post(url, {**kit, 'action': 'add'}, format='json')
        self.assertEqual(with_kit.data['quoted_total'], '630.00')
        wrong_hour = self.client.post(url, {**kit, 'hour': 15, 'action': 'add'}, format='json')
        self.assertEqual(wrong_hour.status_code, status.HTTP_409_CONFLICT)

        issued = self.client.post(url, {'item': 'paddles', 'handoff': 'issued'}, format='json')
        paddle = next(row for row in issued.data['equipment'] if row['item'] == 'paddles')
        self.assertEqual(paddle['handoff'], 'issued')

        removed = self.client.post(url, {**kit, 'action': 'remove'}, format='json')
        self.assertEqual(removed.data['quoted_total'], '480.00')

    def test_staff_reschedule_moves_reservation_and_rejects_taken_times(self):
        staff_user = get_user_model().objects.create_user(
            username='staff', password='test-password', is_staff=True
        )
        self.client.force_authenticate(user=staff_user)
        created = self.client.post(self.create_url, self.payload(), format='json')
        reference = created.data['reference']
        self.client.post(
            reverse('staff-booking-action', kwargs={'reference': reference, 'action': 'confirm'}),
            {},
            format='json',
        )
        self.client.post(
            self.create_url,
            self.payload(slots=[{'court_id': self.court_two.id, 'hour': 12}]),
            format='json',
        )
        url = reverse('staff-booking-reschedule', kwargs={'reference': reference})

        taken = self.client.post(
            url,
            {'date': self.booking_date.isoformat(), 'slots': [{'court_id': self.court_two.id, 'hour': 12}]},
            format='json',
        )
        self.assertEqual(taken.status_code, status.HTTP_409_CONFLICT)

        moved = self.client.post(
            url,
            {'date': self.booking_date.isoformat(), 'slots': [{'court_id': self.court_two.id, 'hour': 14}]},
            format='json',
        )
        self.assertEqual(moved.status_code, status.HTTP_200_OK)
        self.assertEqual(moved.data['slots'][0]['hour'], 14)
        self.assertFalse(
            CourtTimeReservation.objects.filter(court=self.court_one, hour=10).exists()
        )
        self.assertTrue(
            CourtTimeReservation.objects.filter(court=self.court_two, hour=14).exists()
        )

    def test_submitted_quote_stays_fixed_after_court_rate_changes(self):
        created = self.client.post(self.create_url, self.payload(), format='json')
        self.court_one.weekday_rate = '475.00'
        self.court_one.save(update_fields=('weekday_rate',))

        response = self.client.post(
            reverse('booking-request-lookup'),
            {'reference': created.data['reference'], 'mobile': '639185550142'},
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['quoted_total'], '400.00')
        self.assertEqual(response.data['slots'][0]['rate'], '400.00')


    def test_lookup_accepts_local_mobile_format(self):
        created = self.client.post(self.create_url, self.payload(), format='json')

        response = self.client.post(
            reverse('booking-request-lookup'),
            {'reference': created.data['reference'], 'mobile': '0918 555 0142'},
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_staff_manual_booking_and_block_share_availability(self):
        staff_user = get_user_model().objects.create_user(
            username='staff',
            password='test-password',
            is_staff=True,
        )
        manual = {
            'date': self.booking_date.isoformat(),
            'player_name': 'Walk In',
            'mobile': '09185550199',
            'source': 'walk_in',
            'slots': [{'court_id': self.court_one.id, 'hour': 10}],
        }
        self.assertEqual(
            self.client.post(reverse('staff-booking-create'), manual, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        self.client.force_authenticate(user=staff_user)
        created = self.client.post(reverse('staff-booking-create'), manual, format='json')
        self.assertEqual(created.status_code, status.HTTP_201_CREATED)
        self.assertEqual(created.data['status'], BookingRequest.Status.CONFIRMED)
        self.assertEqual(created.data['source'], 'walk_in')

        duplicate = self.client.post(reverse('staff-booking-create'), manual, format='json')
        self.assertEqual(duplicate.status_code, status.HTTP_409_CONFLICT)

        block = {
            'court_id': self.court_one.id,
            'date': self.booking_date.isoformat(),
            'start_hour': 10,
            'end_hour': 12,
            'reason': 'Maintenance',
        }
        overlapping = self.client.post(reverse('staff-blocks'), block, format='json')
        self.assertEqual(overlapping.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(CourtBlock.objects.count(), 0)

        block.update(start_hour=11, end_hour=13)
        blocked = self.client.post(reverse('staff-blocks'), block, format='json')
        self.assertEqual(blocked.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(blocked.data), 2)

        self.client.force_authenticate(user=None)
        availability = self.client.get(
            reverse('courts'), {'date': self.booking_date.isoformat()}
        )
        slots = {slot['hour']: slot['status'] for slot in availability.data['courts'][0]['slots']}
        self.assertEqual(slots[10], 'booked')
        self.assertEqual(slots[11], 'closed')

        self.client.force_authenticate(user=staff_user)
        removed = self.client.delete(
            reverse('staff-block-delete', kwargs={'block_id': blocked.data[0]['id']})
        )
        self.assertEqual(removed.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(CourtTimeReservation.objects.filter(hour=11).count(), 0)
