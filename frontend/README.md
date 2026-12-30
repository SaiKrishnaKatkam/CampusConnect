# CampusConnect frontend

React/Vite frontend for the existing Flask API. It fetches users, events, and
registrations from Flask and refreshes data every 12 seconds while the tab is
active.

## Run locally

1. Start the Flask API using the existing `backend/.env` setup.
2. Copy `.env.example` to `.env` and set `VITE_API_URL` if Flask is not at
   `http://localhost:5000`. Set the variable to the backend origin only (no
   `/api` suffix); the client normalizes an optional suffix too.
3. Run `npm install` and `npm run dev` from this folder.

## Atomic registrations

Run `backend/registration_functions.sql` in the Supabase SQL editor before
using registration and cancellation. It serializes seat claims per event and
checks duplicates, capacity, and closed status in the same database
transaction. Confirm the SQL file's assumptions against the deployed schema:
UUID IDs and `events.capacity`, `events.status`, plus `registrations.id`,
`registrations.user_id`, and `registrations.event_id`.

The event editor sends `title`, `description`, `category`, `event_date`,
`start_time`, `end_time`, `location`, `capacity`, and `organizer_id`. If the
existing `events` table uses different column names, update that form payload
and the capacity/date adapters in `src/main.jsx` to match it.

Role switching is a local interface choice, not authentication. The user
selector reads the existing `users` table; no user records are created here.

## Deploy to Vercel

- Import this GitHub repository into Vercel and set **Root Directory** to
  `frontend`.
- Framework preset: **Vite**. Build command: `npm run build`. Output directory:
  `dist`. Install command: `npm install`.
- Add `VITE_API_URL` to Production, Preview, and Development environments. Use
  the HTTPS origin shown for the deployed Render service, without a trailing
  slash or `/api` suffix.
- Redeploy after changing this variable. Vite embeds it at build time.

`vercel.json` provides the SPA fallback to `index.html`. The Flask API accepts
the frontend's GET, POST, PUT, PATCH, and DELETE requests and returns JSON.
