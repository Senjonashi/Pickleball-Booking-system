import os
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone

from booking.models import Court, InventoryItem, Session, Venue
from booking.services import BookingRuleError
from booking.session_services import create_session, register_for_session


class Command(BaseCommand):
    help = 'Create or update the Mactan Pickleball Club demo venue and inventory.'

    def handle(self, *args, **options):
        venue, _ = Venue.objects.get_or_create(
            name='Mactan Pickleball Club',
            defaults={
                'location': 'Lapu-Lapu City, Cebu',
                'timezone_name': 'Asia/Manila',
                'currency': 'PHP',
                'contact_phone': '',
                'contact_email': '',
                'booking_link': 'https://m.me/mactanpickleballclub',
                'initials': 'MPC',
                'description': 'Submit your details and the venue will confirm your schedule.',
            },
        )
        court_defaults = (
            ('Court 1', '400.00', '400.00', 'Classic court · Near entrance'),
            ('Court 2', '400.00', '500.00', 'Covered court · Center'),
            ('Court 3', '450.00', '450.00', 'Outdoor court'),
            ('Court 4', '400.00', '400.00', 'Practice court'),
        )
        for name, weekday_rate, weekend_rate, detail in court_defaults:
            Court.objects.get_or_create(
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
            InventoryItem.objects.get_or_create(
                key=key,
                defaults={
                    'name': name,
                    'unit': unit,
                    'rate': rate,
                    'stock': stock,
                    'is_available': True,
                },
            )

        self.seed_sessions()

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

    def seed_sessions(self):
        if Session.objects.exists():
            return
        today = timezone.localdate()
        plan = (
            (1, 'Court 4', 9, 12, 'open_play', 'Beginner Open Play', 'Beginner', 8, '300.00', '',
             'New to pickleball? Build confidence with scoring and basic shots.', 6),
            (1, 'Court 2', 18, 21, 'open_play', 'Intermediate Rally Night', 'Intermediate', 6, '250.00', '',
             'Comfortable with the rules and able to sustain a rally.', 1),
            (1, 'Court 1', 20, 22, 'open_play', 'Advanced Challenge Court', 'Advanced', 4, '300.00', '',
             'Experienced players looking for faster, more competitive games.', 4),
            (2, 'Court 3', 14, 16, 'clinic', 'Beginner Clinic', 'Beginner', 8, '350.00', 'Coach Ana',
             'Learn grips, dinking and serving in a small group.', 4),
            (3, 'Court 1', 16, 17, 'private', 'Private lesson with Coach Marco', 'All levels', 1, '900.00',
             'Coach Marco', 'One-on-one coaching tailored to your game.', 0),
        )
        number = 0
        for offset, court_name, start, end, category, title, level, capacity, price, coach, text, filled in plan:
            court = Court.objects.get(name=court_name)
            try:
                session = create_session(
                    date=today + timedelta(days=offset),
                    court_id=court.id,
                    start_hour=start,
                    end_hour=end,
                    category=category,
                    title=title,
                    skill_level=level,
                    capacity=capacity,
                    price=price,
                    coach=coach,
                    description=text,
                )
                for index in range(filled):
                    number += 1
                    register_for_session(
                        session_id=session.id,
                        player_name=f'Demo Player {index + 1}',
                        mobile=f'6390000{number:05d}',
                    )
            except BookingRuleError as error:
                self.stdout.write(f'Skipped session "{title}": {error}')
