# Pickleball Booking System

A full-stack booking app for Mactan Pickleball Club, built as an internship project. The current milestone is a responsive player booking flow and a browser-only staff demo view.

## Stack

- Frontend: React, TypeScript, and Vite (`frontend/`)
- Planned backend: Django REST Framework
- Planned database: MySQL
- Venue time zone: Asia/Manila (UTC+8)
- Currency: Philippine peso (₱)

## Run the frontend

Install Node.js, then run:

```powershell
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite. To check the frontend build and lint:

```powershell
npm run build
npm run lint
```

## Current frontend milestone

- Responsive private court booking screen with four demo courts and weekday/weekend rates.
- Hourly availability grouped into overnight, morning, afternoon, and evening.
- Multi-court and multi-hour selection, a date-change warning, and individual slot removal.
- Philippine-peso quote with quantity-limited paddle and ball rentals, hourly training-kit and ball-machine rentals, and a fixed-price beginner bundle. Equipment choices are included in saved requests and staff review.
- Demo request submission, generated reference, and lookup using the reference and mobile number.
- Player/Staff demo perspective switch. Staff has agenda/grid calendar views, date and time navigation, pending-request review and confirmation/decline/cancellation, a multi-hour manual booking form with source tracking, a court/date/time-range block form, a Sessions view for creating sessions and managing participant check-in and spots, Court settings for venue details, court hours/rates, and shared inventory, and daily Reports for booking metrics, court hours, attendance, and records.
- Player navigation for private court booking, Open Play discovery, and coaching sessions.

Requests, court blocks, staff-created sessions and roster changes, and venue/court/inventory settings are stored in the current browser's `localStorage` for this frontend demo only. Court rates, hours, and inventory settings affect the player booking quote and availability in that browser. They are not shared across browsers and are not protected like real booking data. An open staff request drawer is restored after a page refresh, but unconfirmed add-on and equipment handoff edits reset to the default request state. The staff calendar, session roster, and Reports include illustrative sample data; payment totals are not connected to a payment system. These are not real records. The Staff switch is only a preview—not authentication or authorization. Availability and rates are sample UI data, not authoritative. Do not use this version to accept real bookings.

## Planned milestones

1. Complete the player frontend: Open Play and coaching discovery, registration, and waitlist states.
2. Build the Django API and MySQL data model for courts, availability, requests, sessions, and staff.
3. Connect the frontend to the API; move price, availability, and booking validation to the server.
4. Connect staff booking, court-block, session, roster, and venue settings to the backend; add production reports and protect staff actions with server-side authorization.

## Booking assumptions for the first UI

- The prototype shows courts open 24 hours by default; the demo UI follows that assumption for all four courts.
- Court time is shown in Cebu local time. Each selectable time is a one-hour interval.
- Sample weekday rates are ₱350–₱450 per hour; weekend rates are ₱400–₱500 per hour.
- Rental paddles cost ₱80 per booking (stock 8), ball packs ₱150 each (stock 12), training kits ₱150 per selected court hour (stock 1), and ball machines ₱300 per selected court hour (stock 1). Hourly gear is assigned to individual selected time slots and cannot be assigned to overlapping court times. The beginner bundle is a fixed ₱470 add-on.
- Player requests start as Pending; the demo staff view can confirm, decline, or cancel them locally. Manual staff bookings are confirmed immediately in the demo.

These are frontend sample values. The staff Court settings tab can edit demo values locally; the backend should become the authoritative source when integrated.
