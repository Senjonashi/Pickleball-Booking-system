from django.db import models
from django.db.models import Q


class Venue(models.Model):
    name = models.CharField(max_length=120)
    location = models.CharField(max_length=200)
    timezone_name = models.CharField(max_length=64, default='Asia/Manila')
    currency = models.CharField(max_length=3, default='PHP')
    contact_phone = models.CharField(max_length=32, blank=True)
    contact_email = models.EmailField(blank=True)
    booking_link = models.URLField(blank=True)
    description = models.TextField(blank=True)
    initials = models.CharField(max_length=4, blank=True)
    show_open_play = models.BooleanField(default=True)
    show_coaching = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.name


class Court(models.Model):
    class OperatingMode(models.TextChoices):
        ALL_DAY = 'all_day', 'Open 24 hours'
        CUSTOM = 'custom', 'Custom hours'
        CLOSED = 'closed', 'Closed'

    venue = models.ForeignKey(Venue, on_delete=models.CASCADE, related_name='courts')
    name = models.CharField(max_length=80)
    detail = models.CharField(max_length=200, blank=True)
    weekday_rate = models.DecimalField(max_digits=9, decimal_places=2)
    weekend_rate = models.DecimalField(max_digits=9, decimal_places=2)
    operating_mode = models.CharField(
        max_length=12,
        choices=OperatingMode.choices,
        default=OperatingMode.ALL_DAY,
    )
    opens_at_hour = models.PositiveSmallIntegerField(default=0)
    closes_at_hour = models.PositiveSmallIntegerField(default=24)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ('id',)
        constraints = [
            models.UniqueConstraint(fields=('venue', 'name'), name='unique_court_name_per_venue'),
            models.CheckConstraint(
                condition=Q(weekday_rate__gte=0) & Q(weekend_rate__gte=0),
                name='court_rates_nonnegative',
            ),
            models.CheckConstraint(
                condition=Q(opens_at_hour__lt=models.F('closes_at_hour')),
                name='court_open_hour_before_close_hour',
            ),
            models.CheckConstraint(
                condition=Q(opens_at_hour__lte=23) & Q(closes_at_hour__lte=24),
                name='court_hours_within_day',
            ),
        ]

    def __str__(self):
        return self.name


class InventoryItem(models.Model):
    class Unit(models.TextChoices):
        BOOKING = 'booking', 'Per booking'
        PACK = 'pack', 'Per pack'
        HOUR = 'hour', 'Per court-hour'

    key = models.SlugField(max_length=48, unique=True)
    name = models.CharField(max_length=100)
    unit = models.CharField(max_length=12, choices=Unit.choices)
    rate = models.DecimalField(max_digits=9, decimal_places=2)
    stock = models.PositiveSmallIntegerField(default=0)
    is_available = models.BooleanField(default=True)

    class Meta:
        ordering = ('id',)
        constraints = [
            models.CheckConstraint(condition=Q(rate__gte=0), name='inventory_rate_nonnegative'),
        ]

    def __str__(self):
        return self.name


class BookingRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        CONFIRMED = 'confirmed', 'Confirmed'
        DECLINED = 'declined', 'Declined'
        CANCELLED = 'cancelled', 'Cancelled'

    class Source(models.TextChoices):
        ONLINE = 'online', 'Online'
        WALK_IN = 'walk_in', 'Walk-in'
        PHONE = 'phone', 'Phone'
        FACEBOOK = 'facebook', 'Facebook'
        OTHER = 'other', 'Other'

    reference = models.CharField(max_length=20, unique=True)
    venue = models.ForeignKey(Venue, on_delete=models.PROTECT, related_name='booking_requests')
    date = models.DateField()
    player_name = models.CharField(max_length=120)
    mobile = models.CharField(max_length=24)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    source = models.CharField(max_length=12, choices=Source.choices, default=Source.ONLINE)
    quoted_total = models.DecimalField(max_digits=10, decimal_places=2)
    checked_in_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('-created_at',)
        indexes = [
            models.Index(fields=('date', 'status'), name='booking_date_status_idx'),
            models.Index(fields=('reference', 'mobile'), name='booking_lookup_idx'),
        ]
        constraints = [
            models.CheckConstraint(condition=Q(quoted_total__gte=0), name='booking_total_nonnegative'),
        ]

    def __str__(self):
        return f'{self.reference} · {self.player_name}'


class BookingPayment(models.Model):
    class Method(models.TextChoices):
        CASH = 'cash', 'Cash'
        GCASH = 'gcash', 'GCash'
        BANK = 'bank_transfer', 'Bank transfer'
        OTHER = 'other', 'Other'

    booking = models.ForeignKey(BookingRequest, on_delete=models.CASCADE, related_name='payments')
    method = models.CharField(max_length=16, choices=Method.choices)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    note = models.CharField(max_length=120, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('created_at', 'id')
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name='payment_amount_positive'),
        ]


class BookingSlot(models.Model):
    booking = models.ForeignKey(BookingRequest, on_delete=models.CASCADE, related_name='slots')
    court = models.ForeignKey(Court, on_delete=models.PROTECT, related_name='booking_slots')
    hour = models.PositiveSmallIntegerField()
    rate = models.DecimalField(max_digits=9, decimal_places=2)

    class Meta:
        ordering = ('court_id', 'hour')
        constraints = [
            models.UniqueConstraint(
                fields=('booking', 'court', 'hour'),
                name='unique_court_hour_per_booking',
            ),
            models.CheckConstraint(
                condition=Q(hour__gte=0) & Q(hour__lte=23),
                name='booking_slot_hour_within_day',
            ),
            models.CheckConstraint(condition=Q(rate__gte=0), name='booking_slot_rate_nonnegative'),
        ]


class BookingEquipment(models.Model):
    booking = models.ForeignKey(
        BookingRequest,
        on_delete=models.CASCADE,
        related_name='equipment',
    )
    item = models.ForeignKey(InventoryItem, on_delete=models.PROTECT, related_name='booking_items')
    slot = models.ForeignKey(
        BookingSlot,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='equipment',
    )
    quantity = models.PositiveSmallIntegerField(default=1)
    unit_rate = models.DecimalField(max_digits=9, decimal_places=2)
    handoff = models.CharField(max_length=10, blank=True, default='')

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=('booking', 'item', 'slot'),
                name='unique_equipment_per_booking_slot',
            ),
            models.CheckConstraint(
                condition=Q(quantity__gte=1),
                name='booking_equipment_quantity_positive',
            ),
            models.CheckConstraint(
                condition=Q(unit_rate__gte=0),
                name='booking_equipment_rate_nonnegative',
            ),
        ]


class CourtTimeReservation(models.Model):
    class SourceType(models.TextChoices):
        BOOKING = 'booking', 'Private booking'
        SESSION = 'session', 'Session'
        BLOCK = 'block', 'Staff block'

    court = models.ForeignKey(Court, on_delete=models.CASCADE, related_name='reservations')
    date = models.DateField()
    hour = models.PositiveSmallIntegerField()
    source_type = models.CharField(max_length=12, choices=SourceType.choices)
    source_id = models.PositiveBigIntegerField()

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=('court', 'date', 'hour'),
                name='unique_reserved_court_hour',
            ),
            models.CheckConstraint(
                condition=Q(hour__gte=0) & Q(hour__lte=23),
                name='reservation_hour_within_day',
            ),
        ]
        indexes = [models.Index(fields=('date', 'hour'), name='reservation_date_hour_idx')]

    def __str__(self):
        return f'{self.court} · {self.date} · {self.hour}:00'

class Session(models.Model):
    class Category(models.TextChoices):
        OPEN_PLAY = 'open_play', 'Open play'
        CLINIC = 'clinic', 'Clinic'
        PRIVATE = 'private', 'Private lesson'

    class Status(models.TextChoices):
        SCHEDULED = 'scheduled', 'Scheduled'
        CANCELLED = 'cancelled', 'Cancelled'

    venue = models.ForeignKey(Venue, on_delete=models.CASCADE, related_name='sessions')
    court = models.ForeignKey(Court, on_delete=models.PROTECT, related_name='sessions')
    date = models.DateField()
    start_hour = models.PositiveSmallIntegerField()
    end_hour = models.PositiveSmallIntegerField()
    category = models.CharField(max_length=12, choices=Category.choices)
    title = models.CharField(max_length=120)
    skill_level = models.CharField(max_length=20, default='All levels')
    capacity = models.PositiveSmallIntegerField()
    price = models.DecimalField(max_digits=9, decimal_places=2)
    coach = models.CharField(max_length=80, blank=True)
    description = models.CharField(max_length=300, blank=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.SCHEDULED)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('date', 'start_hour', 'id')
        constraints = [
            models.CheckConstraint(
                condition=Q(start_hour__gte=0) & Q(end_hour__lte=24) & Q(end_hour__gt=models.F('start_hour')),
                name='session_hours_valid',
            ),
            models.CheckConstraint(condition=Q(capacity__gte=1), name='session_capacity_positive'),
            models.CheckConstraint(condition=Q(price__gte=0), name='session_price_nonnegative'),
        ]

    def __str__(self):
        return f'{self.title} · {self.date}'


class SessionRegistration(models.Model):
    class Status(models.TextChoices):
        REQUESTED = 'requested', 'Pending confirmation'
        CONFIRMED = 'confirmed', 'Confirmed'
        CHECKED_IN = 'checked_in', 'Checked in'
        WAITLISTED = 'waitlisted', 'Waitlisted'
        RELEASED = 'released', 'Released'
        DECLINED = 'declined', 'Declined'
        CANCELLED = 'cancelled', 'Cancelled'

    session = models.ForeignKey(Session, on_delete=models.CASCADE, related_name='registrations')
    reference = models.CharField(max_length=24, unique=True)
    player_name = models.CharField(max_length=120)
    mobile = models.CharField(max_length=24)
    status = models.CharField(max_length=12, choices=Status.choices)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('created_at', 'id')
        indexes = [models.Index(fields=('session', 'mobile'), name='registration_mobile_idx')]

    def __str__(self):
        return f'{self.reference} · {self.player_name}'


class CourtBlock(models.Model):
    court = models.ForeignKey(Court, on_delete=models.CASCADE, related_name='blocks')
    date = models.DateField()
    hour = models.PositiveSmallIntegerField()
    reason = models.CharField(max_length=200)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ('date', 'hour', 'court_id')
        constraints = [
            models.UniqueConstraint(fields=('court', 'date', 'hour'), name='unique_court_block_hour'),
            models.CheckConstraint(
                condition=Q(hour__gte=0) & Q(hour__lte=23),
                name='court_block_hour_within_day',
            ),
        ]

    def __str__(self):
        return f'{self.court} · {self.date} · {self.hour}:00 blocked'
