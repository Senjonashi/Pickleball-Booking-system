from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Court, InventoryItem, Venue
from .serializers import CourtReadSerializer, InventoryItemReadSerializer, VenueReadSerializer


class VenueUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Venue
        fields = (
            'name',
            'location',
            'contact_phone',
            'contact_email',
            'booking_link',
            'description',
            'initials',
            'show_open_play',
            'show_coaching',
        )
        extra_kwargs = {'name': {'trim_whitespace': True}, 'initials': {'trim_whitespace': True}}

    def validate_name(self, value):
        if not value.strip():
            raise serializers.ValidationError('Enter a venue name.')
        return value


class CourtSettingsSerializer(serializers.Serializer):
    operating_mode = serializers.ChoiceField(choices=Court.OperatingMode.choices, required=False)
    opens_at_hour = serializers.IntegerField(min_value=0, max_value=23, required=False)
    closes_at_hour = serializers.IntegerField(min_value=1, max_value=24, required=False)
    weekday_rate = serializers.DecimalField(max_digits=9, decimal_places=2, min_value=0, required=False)
    weekend_rate = serializers.DecimalField(max_digits=9, decimal_places=2, min_value=0, required=False)

    def validate(self, attrs):
        court = self.context['court']
        opens = attrs.get('opens_at_hour', court.opens_at_hour)
        closes = attrs.get('closes_at_hour', court.closes_at_hour)
        if opens >= closes:
            raise serializers.ValidationError('Closing time must be later than opening time.')
        return attrs


class InventorySettingsSerializer(serializers.Serializer):
    rate = serializers.DecimalField(max_digits=9, decimal_places=2, min_value=0, required=False)
    stock = serializers.IntegerField(min_value=0, max_value=32000, required=False)
    is_available = serializers.BooleanField(required=False)


class StaffVenueView(APIView):
    permission_classes = (IsAdminUser,)

    def patch(self, request):
        venue = Venue.objects.order_by('id').first()
        if venue is None:
            raise Http404('Venue has not been configured.')
        serializer = VenueUpdateSerializer(venue, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(VenueReadSerializer(venue).data)


class StaffCourtView(APIView):
    permission_classes = (IsAdminUser,)

    def patch(self, request, court_id: int):
        court = get_object_or_404(Court, id=court_id)
        serializer = CourtSettingsSerializer(data=request.data, context={'court': court})
        serializer.is_valid(raise_exception=True)
        for field, value in serializer.validated_data.items():
            setattr(court, field, value)
        court.save()
        return Response(CourtReadSerializer(court).data)


class StaffInventoryListView(APIView):
    permission_classes = (IsAdminUser,)

    def get(self, request):
        return Response(InventoryItemReadSerializer(InventoryItem.objects.order_by('id'), many=True).data)


class StaffInventoryView(APIView):
    permission_classes = (IsAdminUser,)

    def patch(self, request, key: str):
        item = get_object_or_404(InventoryItem, key=key)
        serializer = InventorySettingsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        for field, value in serializer.validated_data.items():
            setattr(item, field, value)
        item.save()
        return Response(InventoryItemReadSerializer(item).data, status=status.HTTP_200_OK)
