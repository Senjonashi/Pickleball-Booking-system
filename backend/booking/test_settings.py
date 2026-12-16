from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Court, InventoryItem, Venue


class SettingsApiTests(APITestCase):
    def setUp(self):
        self.venue = Venue.objects.create(name='Mactan Pickleball Club', location='Cebu')
        self.court = Court.objects.create(
            venue=self.venue, name='Court 1', weekday_rate='400.00', weekend_rate='450.00'
        )
        self.item = InventoryItem.objects.create(
            key='paddles', name='Rental paddle', unit='booking', rate='80.00', stock=8
        )

    def test_settings_require_staff(self):
        response = self.client.patch(reverse('staff-venue'), {'name': 'Other'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_staff_settings_are_saved_and_served_publicly(self):
        staff = get_user_model().objects.create_user(username='staff', password='pw', is_staff=True)
        self.client.force_authenticate(user=staff)

        venue = self.client.patch(
            reverse('staff-venue'),
            {'name': 'Other Club', 'show_coaching': False, 'initials': 'OC'},
            format='json',
        )
        self.assertEqual(venue.status_code, status.HTTP_200_OK)

        court = self.client.patch(
            reverse('staff-court', kwargs={'court_id': self.court.id}),
            {'operating_mode': 'custom', 'opens_at_hour': 8, 'closes_at_hour': 20, 'weekend_rate': '520.00'},
            format='json',
        )
        self.assertEqual(court.status_code, status.HTTP_200_OK)
        bad_hours = self.client.patch(
            reverse('staff-court', kwargs={'court_id': self.court.id}),
            {'opens_at_hour': 21},
            format='json',
        )
        self.assertEqual(bad_hours.status_code, status.HTTP_400_BAD_REQUEST)

        item = self.client.patch(
            reverse('staff-equipment-item', kwargs={'key': 'paddles'}),
            {'stock': 3, 'is_available': False},
            format='json',
        )
        self.assertEqual(item.status_code, status.HTTP_200_OK)

        self.client.force_authenticate(user=None)
        public_venue = self.client.get(reverse('venue')).data
        self.assertEqual(public_venue['name'], 'Other Club')
        self.assertFalse(public_venue['show_coaching'])
        courts = self.client.get(reverse('courts'), {'date': '2099-01-02'}).data['courts']
        self.assertEqual(courts[0]['operating_mode'], 'custom')
        self.assertEqual(courts[0]['weekend_rate'], '520.00')
        self.assertEqual(self.client.get(reverse('equipment')).data, [])
