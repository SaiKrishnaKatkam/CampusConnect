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

## Render deployment

The included `render.yaml` Blueprint configures the Python web service. In
Render, add the Supabase environment variables as secret environment variables
and deploy the repository.
