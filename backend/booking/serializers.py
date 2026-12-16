from rest_framework import serializers

from .models import (
    BookingEquipment,
    BookingPayment,
    BookingRequest,
    BookingSlot,
    Court,
    CourtBlock,
    InventoryItem,
    Venue,
)


def normalize_mobile(value: str) -> str:
    digits = ''.join(character for character in value if character.isdigit())
    if digits.startswith('0') and len(digits) == 11:
        digits = '63' + digits[1:]
    return digits

class BookingSlotInputSerializer(serializers.Serializer):
    court_id = serializers.IntegerField(min_value=1)
    hour = serializers.IntegerField(min_value=0, max_value=23)


class EquipmentChoiceSerializer(serializers.Serializer):
    item = serializers.SlugField(max_length=48)
    quantity = serializers.IntegerField(min_value=1, default=1)
    slots = BookingSlotInputSerializer(many=True, required=False, default=list)


class BookingRequestCreateSerializer(serializers.Serializer):
    date = serializers.DateField()
    player_name = serializers.CharField(max_length=120, trim_whitespace=True)
    mobile = serializers.CharField(max_length=24, trim_whitespace=True)
    slots = BookingSlotInputSerializer(many=True, allow_empty=False)
    equipment = EquipmentChoiceSerializer(many=True, required=False, default=list)
    quoted_total = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)

    def validate_mobile(self, value: str) -> str:
        normalized = normalize_mobile(value)
        if not 7 <= len(normalized) <= 15:
            raise serializers.ValidationError('Enter a valid mobile number.')
        return normalized

    def validate(self, attrs):
        slot_keys = [(slot['court_id'], slot['hour']) for slot in attrs['slots']]
        if len(slot_keys) != len(set(slot_keys)):
            raise serializers.ValidationError({'slots': 'Court time selections must be unique.'})

        equipment_keys = [choice['item'] for choice in attrs['equipment']]
        if len(equipment_keys) != len(set(equipment_keys)):
            raise serializers.ValidationError({'equipment': 'Each equipment item may be selected once.'})

        selected_slots = set(slot_keys)
        for choice in attrs['equipment']:
            equipment_slot_keys = [
                (slot['court_id'], slot['hour'])
                for slot in choice['slots']
            ]
            if len(equipment_slot_keys) != len(set(equipment_slot_keys)):
                raise serializers.ValidationError(
                    {'equipment': f'Selected times for {choice["item"]} must be unique.'}
                )
            if not set(equipment_slot_keys).issubset(selected_slots):
                raise serializers.ValidationError(
                    {'equipment': f'{choice["item"]} must use a selected court time.'}
                )
        return attrs


class BookingLookupSerializer(serializers.Serializer):
    reference = serializers.CharField(max_length=20, trim_whitespace=True)
    mobile = serializers.CharField(max_length=24, trim_whitespace=True)

    def validate_mobile(self, value: str) -> str:
        normalized = normalize_mobile(value)
        if not 7 <= len(normalized) <= 15:
            raise serializers.ValidationError('Enter a valid mobile number.')
        return normalized


class StaffLoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150, trim_whitespace=True)
    password = serializers.CharField(write_only=True, trim_whitespace=False)


class BookingSlotReadSerializer(serializers.ModelSerializer):
    court_name = serializers.CharField(source='court.name', read_only=True)

    class Meta:
        model = BookingSlot
        fields = ('court_id', 'court_name', 'hour', 'rate')


class BookingEquipmentReadSerializer(serializers.ModelSerializer):
    item = serializers.CharField(source='item.key', read_only=True)
    item_name = serializers.CharField(source='item.name', read_only=True)
    slot = BookingSlotReadSerializer(read_only=True)

    class Meta:
        model = BookingEquipment
        fields = ('item', 'item_name', 'quantity', 'unit_rate', 'slot', 'handoff')


class BookingPaymentReadSerializer(serializers.ModelSerializer):
    class Meta:
        model = BookingPayment
        fields = ('id', 'method', 'amount', 'note', 'created_at')


class BookingRequestReadSerializer(serializers.ModelSerializer):
    slots = BookingSlotReadSerializer(many=True, read_only=True)
    equipment = BookingEquipmentReadSerializer(many=True, read_only=True)
    payments = BookingPaymentReadSerializer(many=True, read_only=True)

    class Meta:
        model = BookingRequest
        fields = (
            'reference',
            'date',
            'player_name',
            'mobile',
            'status',
            'source',
            'quoted_total',
            'checked_in_at',
            'slots',
            'equipment',
            'payments',
            'created_at',
        )


class VenueReadSerializer(serializers.ModelSerializer):
    class Meta:
        model = Venue
        fields = (
            'name',
            'location',
            'timezone_name',
            'currency',
            'contact_phone',
            'contact_email',
            'booking_link',
            'description',
            'initials',
            'show_open_play',
            'show_coaching',
        )


class CourtReadSerializer(serializers.ModelSerializer):
    class Meta:
        model = Court
        fields = (
            'id',
            'name',
            'detail',
            'weekday_rate',
            'weekend_rate',
            'operating_mode',
            'opens_at_hour',
            'closes_at_hour',
        )


class InventoryItemReadSerializer(serializers.ModelSerializer):
    class Meta:
        model = InventoryItem
        fields = ('key', 'name', 'unit', 'rate', 'stock', 'is_available')


class StaffBookingCreateSerializer(serializers.Serializer):
    date = serializers.DateField()
    player_name = serializers.CharField(max_length=120, trim_whitespace=True)
    mobile = serializers.CharField(max_length=24, trim_whitespace=True)
    source = serializers.ChoiceField(
        choices=[
            BookingRequest.Source.WALK_IN,
            BookingRequest.Source.PHONE,
            BookingRequest.Source.FACEBOOK,
            BookingRequest.Source.OTHER,
        ]
    )
    slots = BookingSlotInputSerializer(many=True, allow_empty=False)

    def validate_mobile(self, value: str) -> str:
        normalized = normalize_mobile(value)
        if not 7 <= len(normalized) <= 15:
            raise serializers.ValidationError('Enter a valid mobile number.')
        return normalized

    def validate_slots(self, value):
        keys = [(slot['court_id'], slot['hour']) for slot in value]
        if len(keys) != len(set(keys)):
            raise serializers.ValidationError('Court time selections must be unique.')
        return value


class StaffRescheduleSerializer(serializers.Serializer):
    date = serializers.DateField()
    slots = BookingSlotInputSerializer(many=True, allow_empty=False)

    def validate_slots(self, value):
        keys = [(slot['court_id'], slot['hour']) for slot in value]
        if len(keys) != len(set(keys)):
            raise serializers.ValidationError('Court time selections must be unique.')
        return value


class CourtBlockCreateSerializer(serializers.Serializer):
    court_id = serializers.IntegerField(min_value=1)
    date = serializers.DateField()
    start_hour = serializers.IntegerField(min_value=0, max_value=23)
    end_hour = serializers.IntegerField(min_value=1, max_value=24)
    reason = serializers.CharField(max_length=200, trim_whitespace=True)


class CourtBlockReadSerializer(serializers.ModelSerializer):
    class Meta:
        model = CourtBlock
        fields = ('id', 'court_id', 'date', 'hour', 'reason')
