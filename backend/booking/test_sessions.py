from datetime import timedelta

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Court, CourtTimeReservation, SessionRegistration, Venue


class SessionApiTests(APITestCase):
    def setUp(self):
        venue = Venue.objects.create(name='Mactan Pickleball Club', location='Cebu')
        self.court = Court.objects.create(
            venue=venue, name='Court 1', weekday_rate='400.00', weekend_rate='450.00'
        )
        self.date = (timezone.localdate() + timedelta(days=2)).isoformat()
        self.staff = get_user_model().objects.create_user(
            username='staff', password='pw', is_staff=True
        )
        self.client.force_authenticate(user=self.staff)
        created = self.client.post(
            reverse('staff-sessions'),
            {
                'date': self.date,
                'court_id': self.court.id,
                'start_hour': 18,
                'end_hour': 20,
                'category': 'open_play',
                'title': 'Beginner Open Play',
                'skill_level': 'Beginner',
                'capacity': 2,
                'price': '300.00',
            },
            format='json',
        )
        self.assertEqual(created.status_code, status.HTTP_201_CREATED)
        self.session_id = created.data['id']
        self.client.force_authenticate(user=None)

    def register(self, name, mobile):
        return self.client.post(
            reverse('session-register', kwargs={'session_id': self.session_id}),
            {'player_name': name, 'mobile': mobile},
            format='json',
        )

    def test_full_session_waitlists_rejects_duplicates_and_promotes_after_release(self):
        first = self.register('Ana', '0917 000 0001')
        second = self.register('Ben', '0917 000 0002')
        third = self.register('Cy', '0917 000 0003')
        self.assertEqual(first.data['status'], SessionRegistration.Status.REQUESTED)
        self.assertEqual(second.data['status'], SessionRegistration.Status.REQUESTED)
        self.assertEqual(third.data['status'], SessionRegistration.Status.WAITLISTED)
        self.assertEqual(third.data['waitlist_position'], 1)
        self.assertTrue(first.data['reference'].startswith('MPC-OP-'))

        duplicate = self.register('Ana Again', '+63 917 000 0001')
        self.assertEqual(duplicate.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(duplicate.data['code'], 'duplicate_registration')

        public = self.client.get(reverse('session-list'), {'kind': 'open_play'})
        self.assertEqual(public.data[0]['spots_remaining'], 0)
        self.assertEqual(public.data[0]['waitlist_count'], 1)

        self.client.force_authenticate(user=self.staff)

        def act(registration_id, action):
            return self.client.post(
                reverse(
                    'staff-registration-action',
                    kwargs={'registration_id': registration_id, 'action': action},
                ),
                {},
                format='json',
            )

        full = act(third.data['id'], 'promote')
        self.assertEqual(full.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(full.data['code'], 'session_full')

        self.assertEqual(act(first.data['id'], 'confirm').status_code, status.HTTP_200_OK)
        self.assertEqual(act(first.data['id'], 'check_in').status_code, status.HTTP_200_OK)
        self.assertEqual(act(second.data['id'], 'release').status_code, status.HTTP_200_OK)
        promoted = act(third.data['id'], 'promote')
        self.assertEqual(promoted.status_code, status.HTTP_200_OK)
        statuses = {item['id']: item['status'] for item in promoted.data['registrations']}
        self.assertEqual(statuses[first.data['id']], SessionRegistration.Status.CHECKED_IN)
        self.assertEqual(statuses[third.data['id']], SessionRegistration.Status.CONFIRMED)
        self.assertEqual(statuses[second.data['id']], SessionRegistration.Status.CANCELLED)

    def test_session_hours_block_private_bookings_until_session_is_cancelled(self):
        self.assertEqual(
            CourtTimeReservation.objects.filter(
                court=self.court, source_type=CourtTimeReservation.SourceType.SESSION
            ).count(),
            2,
        )
        booking = self.client.post(
            reverse('booking-request-create'),
            {
                'date': self.date,
                'player_name': 'Alex',
                'mobile': '+63 918 555 0142',
                'slots': [{'court_id': self.court.id, 'hour': 19}],
                'quoted_total': '400.00',
            },
            format='json',
        )
        self.assertEqual(booking.status_code, status.HTTP_409_CONFLICT)

        self.client.force_authenticate(user=self.staff)
        overlap = self.client.post(
            reverse('staff-sessions'),
            {
                'date': self.date,
                'court_id': self.court.id,
                'start_hour': 19,
                'end_hour': 21,
                'category': 'clinic',
                'title': 'Clash',
                'capacity': 4,
                'price': '100.00',
                'coach': 'Coach Ana',
            },
            format='json',
        )
        self.assertEqual(overlap.status_code, status.HTTP_409_CONFLICT)

        deleted = self.client.delete(reverse('staff-session-delete', kwargs={'session_id': self.session_id}))
        self.assertEqual(deleted.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(CourtTimeReservation.objects.count(), 0)

    def test_session_type_rules_for_coach_and_private_capacity(self):
        self.client.force_authenticate(user=self.staff)
        base = {
            'date': self.date,
            'court_id': self.court.id,
            'start_hour': 8,
            'end_hour': 9,
            'title': 'Lesson',
            'price': '900.00',
        }
        url = reverse('staff-sessions')
        no_coach = self.client.post(url, {**base, 'category': 'clinic', 'capacity': 4}, format='json')
        self.assertEqual(no_coach.status_code, status.HTTP_400_BAD_REQUEST)
        big_private = self.client.post(
            url, {**base, 'category': 'private', 'capacity': 2, 'coach': 'Coach Marco'}, format='json'
        )
        self.assertEqual(big_private.status_code, status.HTTP_400_BAD_REQUEST)
        private = self.client.post(
            url, {**base, 'category': 'private', 'capacity': 1, 'coach': 'Coach Marco'}, format='json'
        )
        self.assertEqual(private.status_code, status.HTTP_201_CREATED)
        open_play = self.client.post(
            url,
            {**base, 'start_hour': 10, 'end_hour': 11, 'category': 'open_play', 'capacity': 8, 'coach': 'Ignored'},
            format='json',
        )
        self.assertEqual(open_play.status_code, status.HTTP_201_CREATED)
        self.assertEqual(open_play.data['coach'], '')

    def test_registration_reference_lookup_needs_matching_mobile(self):
        registration = self.register('Ana', '0917 000 0001')
        url = reverse('session-lookup')
        found = self.client.post(
            url, {'reference': registration.data['reference'], 'mobile': '09170000001'}, format='json'
        )
        self.assertEqual(found.status_code, status.HTTP_200_OK)
        self.assertEqual(found.data['session_title'], 'Beginner Open Play')
        wrong = self.client.post(
            url, {'reference': registration.data['reference'], 'mobile': '09170000009'}, format='json'
        )
        self.assertEqual(wrong.status_code, status.HTTP_404_NOT_FOUND)

    def test_staff_session_endpoints_require_staff(self):
        self.assertEqual(self.client.get(reverse('staff-sessions')).status_code, status.HTTP_403_FORBIDDEN)
