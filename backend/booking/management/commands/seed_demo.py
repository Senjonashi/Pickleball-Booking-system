import os

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from booking.models import Court, InventoryItem, Venue


class Command(BaseCommand):
    help = 'Create or update the Mactan Pickleball Club demo venue and inventory.'

    def handle(self, *args, **options):
        venue, _ = Venue.objects.update_or_create(
            name='Mactan Pickleball Club',
            defaults={
                'location': 'Lapu-Lapu City, Cebu',
                'timezone_name': 'Asia/Manila',
                'currency': 'PHP',
                'contact_phone': '',
                'contact_email': '',
                'booking_link': '',
                'description': 'Demo pickleball venue.',
            },
        )
        court_defaults = (
            ('Court 1', '400.00', '400.00', 'Classic court · Near entrance'),
            ('Court 2', '400.00', '500.00', 'Covered court · Center'),
            ('Court 3', '450.00', '450.00', 'Outdoor court'),
            ('Court 4', '400.00', '400.00', 'Practice court'),
        )
        for name, weekday_rate, weekend_rate, detail in court_defaults:
            Court.objects.update_or_create(
                venue=venue,
                name=name,
                defaults={
                    'weekday_rate': weekday_rate,
                    'weekend_rate': weekend_rate,
                    'detail': detail,
                    'operating_mode': Court.OperatingMode.ALL_DAY,
                    'opens_at_hour': 0,
                    'closes_at_hour': 24,
                    'is_active': True,
                },
            )

        inventory_defaults = (
            ('paddles', 'Rental paddle', InventoryItem.Unit.BOOKING, '80.00', 8),
            ('ball_packs', 'Ball pack', InventoryItem.Unit.PACK, '150.00', 12),
            (
                'training_kit',
                'Training kit with cones and targets',
                InventoryItem.Unit.HOUR,
                '150.00',
                1,
            ),
            ('ball_machine', 'Ball machine', InventoryItem.Unit.HOUR, '300.00', 1),
            ('beginner_bundle', 'Beginner bundle', InventoryItem.Unit.BOOKING, '470.00', 8),
        )
        for key, name, unit, rate, stock in inventory_defaults:
            InventoryItem.objects.update_or_create(
                key=key,
                defaults={
                    'name': name,
                    'unit': unit,
                    'rate': rate,
                    'stock': stock,
                    'is_available': True,
                },
            )

        staff_username = os.environ.get('DEMO_STAFF_USERNAME')
        staff_password = os.environ.get('DEMO_STAFF_PASSWORD')
        if staff_username and staff_password:
            user, _ = get_user_model().objects.get_or_create(username=staff_username)
            user.is_staff = True
            user.set_password(staff_password)
            user.save()
            self.stdout.write(f'Demo staff account "{staff_username}" is ready.')
        else:
            self.stdout.write('Set DEMO_STAFF_USERNAME and DEMO_STAFF_PASSWORD to create a staff login.')

        self.stdout.write(self.style.SUCCESS('Demo venue, courts, and inventory are ready.'))
