# CampusConnect API

Flask API for the CampusConnect backend, backed by Supabase.

## Local setup

1. Create `backend/.env` from `backend/.env.example`.
2. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.
3. Install dependencies:

   ```bash
   pip install -r backend/requirements.txt
   ```

4. Run the API:

   ```bash
   python backend/app.py
   ```

The API includes a deployment health check at `/healthz`.

## Frontend

The React application is in `frontend/`. Start the backend, then follow
`frontend/README.md` to configure `VITE_API_URL` and run the Vite app.

Registration and cancellation use the transactional Supabase functions in
`backend/registration_functions.sql`. Review the documented table/column
assumptions and apply that SQL in Supabase before enabling registrations.

## Render deployment

The included `render.yaml` Blueprint configures the Python web service. In
Render, add the Supabase environment variables as secret environment variables
and deploy the repository.

## Frontend on Vercel

Import the repository with `frontend` as the Vercel root directory. Set the
framework to Vite, build command to `npm run build`, and output directory to
`dist`. Configure `VITE_API_URL` to the HTTPS origin shown in the Render
dashboard. See `frontend/README.md` for the full setup.
