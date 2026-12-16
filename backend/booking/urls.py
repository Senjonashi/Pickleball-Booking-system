from django.urls import path

from .session_api import (
    PublicSessionListView,
    SessionRegisterView,
    StaffRegistrationActionView,
    StaffSessionDeleteView,
    StaffSessionListCreateView,
)
from .views import (
    BookingRequestCreateView,
    BookingRequestLookupView,
    CourtAvailabilityView,
    HealthView,
    InventoryView,
    StaffBlockDeleteView,
    StaffBlockListCreateView,
    StaffBookingActionView,
    StaffBookingCreateView,
    StaffBookingListView,
    StaffBookingRescheduleView,
    StaffCsrfView,
    StaffLoginView,
    StaffLogoutView,
    StaffSessionView,
    VenueView,
)

urlpatterns = [
    path('health/', HealthView.as_view(), name='health'),
    path('auth/csrf/', StaffCsrfView.as_view(), name='staff-csrf'),
    path('auth/login/', StaffLoginView.as_view(), name='staff-login'),
    path('auth/session/', StaffSessionView.as_view(), name='staff-session'),
    path('auth/logout/', StaffLogoutView.as_view(), name='staff-logout'),
    path('venue/', VenueView.as_view(), name='venue'),
    path('courts/', CourtAvailabilityView.as_view(), name='courts'),
    path('equipment/', InventoryView.as_view(), name='equipment'),
    path('booking-requests/', BookingRequestCreateView.as_view(), name='booking-request-create'),
    path(
        'booking-requests/lookup/',
        BookingRequestLookupView.as_view(),
        name='booking-request-lookup',
    ),
    path('sessions/', PublicSessionListView.as_view(), name='session-list'),
    path('sessions/<int:session_id>/register/', SessionRegisterView.as_view(), name='session-register'),
    path('staff/sessions/', StaffSessionListCreateView.as_view(), name='staff-sessions'),
    path('staff/sessions/<int:session_id>/', StaffSessionDeleteView.as_view(), name='staff-session-delete'),
    path(
        'staff/session-registrations/<int:registration_id>/<str:action>/',
        StaffRegistrationActionView.as_view(),
        name='staff-registration-action',
    ),
    path('staff/booking-requests/', StaffBookingListView.as_view(), name='staff-booking-list'),
    path('staff/bookings/', StaffBookingCreateView.as_view(), name='staff-booking-create'),
    path('staff/blocks/', StaffBlockListCreateView.as_view(), name='staff-blocks'),
    path('staff/blocks/<int:block_id>/', StaffBlockDeleteView.as_view(), name='staff-block-delete'),
    path(
        'staff/booking-requests/<str:reference>/reschedule/',
        StaffBookingRescheduleView.as_view(),
        name='staff-booking-reschedule',
    ),
    path(
        'staff/booking-requests/<str:reference>/<str:action>/',
        StaffBookingActionView.as_view(),
        name='staff-booking-action',
    ),
]
