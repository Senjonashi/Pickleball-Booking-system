# Pickleball Booking System

A full-stack booking app for Mactan Pickleball Club, built as an internship project. The player booking flow and the staff booking tools run on a Django API and MySQL; Open Play/coaching sessions and settings are still being connected (see Current frontend milestone).

## Stack

- Frontend: React, TypeScript, and Vite (`frontend/`)
- Backend: Django REST Framework (`backend/`)
- Database: MySQL, configurable to SQLite for local development and tests
- Venue time zone: Asia/Manila (UTC+8)
- Currency: Philippine peso (₱)

## Setup and run

Requirements: Python 3.12 or newer, Node.js 20 or newer, and MySQL 8 (MySQL Workbench is optional and only used to view the data). All commands are PowerShell. The backend steps run inside the `backend` folder and the frontend steps inside `frontend`.

### 1. Database

Make sure the MySQL server is running, then create the database (in Workbench or any MySQL client):

```sql
CREATE DATABASE pickleball_booking CHARACTER SET utf8mb4;
```

No MySQL? Set `DB_ENGINE=sqlite` in `backend\.env` (step 2) to use a local SQLite file instead.

### 2. Backend (Django, http://127.0.0.1:8000)

Everything in this step runs from inside the `backend` folder:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

After `Activate.ps1` your prompt starts with `(.venv)`; that means the virtual environment is active in this terminal, so `python` and `pip` use it. If PowerShell blocks the script, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once and retry. Activation lasts only for the current terminal: in a new terminal, run `cd backend` and `.\.venv\Scripts\Activate.ps1` again. Type `deactivate` to leave it.

Open `backend\.env` and set `DB_USER`, `DB_PASSWORD`, and your own `DJANGO_SECRET_KEY`. Also set `DEMO_STAFF_USERNAME` and `DEMO_STAFF_PASSWORD`: this is the staff login you will use. `.env` is gitignored; never commit it. Then, still inside `backend` with the venv active, load the schema and demo data and start the server:

```powershell
python manage.py migrate
python manage.py seed_demo
python manage.py runserver
```

`seed_demo` creates Mactan Pickleball Club, its four courts, equipment inventory, and the staff user from `.env`. It is safe to run again. Leave this terminal open.
### 3. Frontend (React, http://localhost:5173)

Open a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Vite proxies `/api` to Django, so the backend must be running. Use the Player/Staff switch at the top; choosing Staff shows the sign-in form, where you enter the demo staff credentials from `backend\.env`.

The Player/Staff switch is only a demo view toggle (as in the Figma prototype). Staff data and actions are protected by staff sign-in and server-side authorization, so unauthenticated players cannot call staff endpoints. Django admin is at http://127.0.0.1:8000/admin/ (create an admin with `manage.py createsuperuser` if wanted).

### Checks

```powershell
# in backend (venv active)
python manage.py test booking

# in frontend
npm run lint
npm run build
```

The backend tests use whichever database `.env` selects (MySQL needs permission to create a `test_` database).

### Troubleshooting

- `Activate.ps1` not found, or `No module named django`: make sure you are inside `backend` (`cd backend`) and run `.\.venv\Scripts\Activate.ps1` first. If you are in the repository root, the path is `backend\.venv\Scripts\Activate.ps1`.
- Database connection error: check MySQL is running and `DB_USER`/`DB_PASSWORD` in `backend\.env`.
- Staff sign-in fails: run `seed_demo` again after editing the `DEMO_STAFF_*` values.
- Page shows a data error: Django is not running on port 8000.
## Current frontend milestone

- Responsive private court booking screen with four demo courts and weekday/weekend rates.
- Hourly availability grouped into overnight, morning, afternoon, and evening.
- Multi-court and multi-hour selection, a date-change warning, and individual slot removal.
- Philippine-peso quote with quantity-limited paddle and ball rentals, hourly training-kit and ball-machine rentals, and a fixed-price beginner bundle. Equipment choices are included in saved requests and staff review.
- Demo request submission, generated reference, and lookup using the reference and mobile number.
- Player/Staff demo perspective switch. Staff has agenda/grid calendar views, date and time navigation, pending-request review and confirmation/decline/cancellation, a multi-hour manual booking form with source tracking, a court/date/time-range block form, a Sessions view for creating sessions and managing participant check-in and spots, Court settings for venue details, court hours/rates, and shared inventory, and daily Reports for booking metrics, court hours, attendance, and records.
- Player navigation for private court booking, Open Play discovery, and coaching sessions.

Private court booking, staff booking tools, Open Play and coaching sessions (roster, capacity, waitlist, check-in, release, promote, duplicate-mobile rejection, no overlap with private bookings) and venue/court/inventory settings are connected to the Django API and MySQL. Players can look up either a booking reference or a session registration reference with their mobile number. Reports show booking counts by status and a **quoted** value for confirmed bookings (not payments received).

## Acceptance checklist

1. Book a court as a player, confirm it as staff, then look it up by reference and mobile number.
2. Submit a second request for the same court-hour: it is rejected as a conflict.
3. Fill an Open Play session: the next player is waitlisted; freeing a spot lets staff promote them; the same mobile cannot register twice.
4. Create a block or a session over a booked hour: it is rejected; remove a block from Block time and the hour opens again.
5. Change court hours or rates in Court settings, reload, and confirm the values persist and new quotes use them.

## Known limitations

- Booking check-in, payments and request-drawer equipment edits (add/remove, issued/returned) are all saved to the server. Equipment added by staff is checked against stock.
- Reports show quoted values alongside recorded payments.
- Session registrations have no separate decline status: Decline releases the registration.
- On phones (≤700px) the page is scaled up with CSS `zoom` for readability; it has not been checked on real devices.
- Do not use this version to accept real bookings.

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
