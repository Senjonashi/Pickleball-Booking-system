from django.contrib import admin

from .models import (
    BookingEquipment,
    BookingRequest,
    BookingSlot,
    Court,
    CourtTimeReservation,
    InventoryItem,
    Venue,
)


class BookingSlotInline(admin.TabularInline):
    model = BookingSlot
    extra = 0
    readonly_fields = ('court', 'hour', 'rate')


class BookingEquipmentInline(admin.TabularInline):
    model = BookingEquipment
    extra = 0
    readonly_fields = ('item', 'slot', 'quantity', 'unit_rate')


@admin.register(BookingRequest)
class BookingRequestAdmin(admin.ModelAdmin):
    list_display = ('reference', 'player_name', 'date', 'status', 'source', 'quoted_total')
    list_filter = ('status', 'source', 'date')
    search_fields = ('reference', 'player_name', 'mobile')
    readonly_fields = ('reference', 'date', 'player_name', 'mobile', 'quoted_total', 'created_at')
    inlines = (BookingSlotInline, BookingEquipmentInline)


@admin.register(Court)
class CourtAdmin(admin.ModelAdmin):
    list_display = ('name', 'venue', 'operating_mode', 'weekday_rate', 'weekend_rate', 'is_active')
    list_filter = ('venue', 'operating_mode', 'is_active')


@admin.register(InventoryItem)
class InventoryItemAdmin(admin.ModelAdmin):
    list_display = ('name', 'key', 'unit', 'rate', 'stock', 'is_available')
    list_filter = ('unit', 'is_available')
    search_fields = ('name', 'key')


@admin.register(Venue)
class VenueAdmin(admin.ModelAdmin):
    list_display = ('name', 'location', 'timezone_name', 'currency')


@admin.register(CourtTimeReservation)
class CourtTimeReservationAdmin(admin.ModelAdmin):
    list_display = ('court', 'date', 'hour', 'source_type', 'source_id')
    list_filter = ('source_type', 'date', 'court')
