# Pickleball Booking System

A full-stack booking app for Mactan Pickleball Club, built as an internship project. The current milestone is a responsive player booking flow and a browser-only staff demo view.

## Stack

- Frontend: React, TypeScript, and Vite (`frontend/`)
- Backend: Django REST Framework (`backend/`)
- Database: MySQL, configurable to SQLite for local development and tests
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

## Run the backend

The backend uses Django REST Framework. From the repository root in PowerShell:

```powershell
py -3.12 -m venv backend\.venv
& .\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
Copy-Item backend\.env.example backend\.env
```

Create a MySQL database in MySQL Workbench (the Workbench client needs a running MySQL Server):

```sql
CREATE DATABASE pickleball_booking CHARACTER SET utf8mb4;
```

Set the database username and password in `backend\.env`, then run:

```powershell
& .\backend\.venv\Scripts\python.exe backend\manage.py migrate
& .\backend\.venv\Scripts\python.exe backend\manage.py seed_demo
& .\backend\.venv\Scripts\python.exe backend\manage.py runserver
```

`seed_demo` also creates the demo staff login from `DEMO_STAFF_USERNAME` and `DEMO_STAFF_PASSWORD` in `backend\.env` (set your own values; they are never committed). Start the frontend with `npm run dev` in `frontend` while Django runs; Vite proxies `/api` to `http://127.0.0.1:8000`, then open the Staff view and sign in. The Player/Staff switch is only a demo view toggle (as in the Figma prototype); staff data and actions are protected by staff sign-in and server-side authorization, so unauthenticated players cannot call staff endpoints.

The API is available at `http://127.0.0.1:8000/api/` and Django staff administration at `http://127.0.0.1:8000/admin/`. Use `backend\.env.example` as the local configuration template; keep `backend\.env` and real credentials out of source control. Without a local `backend\.env`, the project uses SQLite for development and tests. Run backend tests with `& .\backend\.venv\Scripts\python.exe backend\manage.py test booking`.

## Current frontend milestone

- Responsive private court booking screen with four demo courts and weekday/weekend rates.
- Hourly availability grouped into overnight, morning, afternoon, and evening.
- Multi-court and multi-hour selection, a date-change warning, and individual slot removal.
- Philippine-peso quote with quantity-limited paddle and ball rentals, hourly training-kit and ball-machine rentals, and a fixed-price beginner bundle. Equipment choices are included in saved requests and staff review.
- Demo request submission, generated reference, and lookup using the reference and mobile number.
- Player/Staff demo perspective switch. Staff has agenda/grid calendar views, date and time navigation, pending-request review and confirmation/decline/cancellation, a multi-hour manual booking form with source tracking, a court/date/time-range block form, a Sessions view for creating sessions and managing participant check-in and spots, Court settings for venue details, court hours/rates, and shared inventory, and daily Reports for booking metrics, court hours, attendance, and records.
- Player navigation for private court booking, Open Play discovery, and coaching sessions.

Private court booking and the staff booking tools are now connected to the Django API and MySQL: availability, booking submission (with stale-quote and slot-conflict handling), reference-and-mobile lookup, staff login/logout, the staff request list, confirm/decline/cancel, manual bookings, and court blocks. Still local to the browser (`localStorage`/in-memory) for now: Open Play and coaching sessions with rosters, venue/court/inventory settings, staff-drawer equipment edits and handoff drafts. Reports use the API bookings for the selected date plus sample session data. Do not use this version to accept real bookings.

## Backend foundation

The first Django API slice adds configurable venue, court, and inventory records; date-based court availability; private booking requests with fixed price snapshots; quantity/hourly equipment; reference-and-mobile status lookup; and staff-only booking list and confirm/decline/cancel actions. Booking submission recalculates rates and stock, rejects stale quotes for review, and reserves all selected court-hours in one database transaction. A unique court/date/hour reservation constraint prevents two requests from claiming the same hour. Staff login uses Django sessions and CSRF protection; create the staff account locally with `createsuperuser`.

Endpoints currently include `GET /api/health/`, `GET /api/venue/`, `GET /api/courts/?date=YYYY-MM-DD`, `GET /api/equipment/`, `POST /api/booking-requests/`, `POST /api/booking-requests/lookup/`, the `/api/auth/` CSRF/login/session/logout routes, and staff booking request routes under `/api/staff/booking-requests/`. Staff-only `POST /api/staff/bookings/` creates confirmed manual bookings (walk_in/phone/facebook/other) and `GET/POST /api/staff/blocks/` plus `DELETE /api/staff/blocks/<id>/` manage court blocks; both share the same court/date/hour reservation constraint as player requests. Mobile numbers are normalized (`09XXXXXXXXX` becomes `63XXXXXXXXXX`). Session registration and waitlists, editable venue/court settings, and reports are the next backend work.

## Planned milestones

1. Complete Django API support for sessions, waitlists, manual bookings, court blocks, settings, and reports.
2. Connect player booking, Open Play, and coaching screens to the API.
3. Connect staff calendar, session, settings, and report screens; verify server-side authorization and booking conflicts.
4. Complete mobile acceptance tests and demo/test documentation.

## Booking assumptions for the first UI

- The prototype shows courts open 24 hours by default; the demo UI follows that assumption for all four courts.
- Court time is shown in Cebu local time. Each selectable time is a one-hour interval.
- Sample weekday rates are ₱350–₱450 per hour; weekend rates are ₱400–₱500 per hour.
- Rental paddles cost ₱80 per booking (stock 8), ball packs ₱150 each (stock 12), training kits ₱150 per selected court hour (stock 1), and ball machines ₱300 per selected court hour (stock 1). Hourly gear is assigned to individual selected time slots and cannot be assigned to overlapping court times. The beginner bundle is a fixed ₱470 add-on.
- Player requests start as Pending; the demo staff view can confirm, decline, or cancel them locally. Manual staff bookings are confirmed immediately in the demo.

These are frontend sample values. The staff Court settings tab can edit demo values locally; the backend should become the authoritative source when integrated.
