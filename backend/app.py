import os
import threading
from pathlib import Path

from dotenv import load_dotenv  # type: ignore
from flask import Flask, jsonify, request  # type: ignore
from postgrest import APIError  # type: ignore
from supabase import Client, create_client  # type: ignore

load_dotenv(Path(__file__).with_name(".env"))

app = Flask(__name__)

_supabase: Client | None = None
_registration_locks: dict[str, threading.RLock] = {}
_registration_locks_guard = threading.Lock()


def registration_lock(event_id: str) -> threading.RLock:
    # This fallback is used only until the transactional SQL function is
    # installed. It serializes simultaneous requests handled by this process.
    with _registration_locks_guard:
        return _registration_locks.setdefault(event_id, threading.RLock())


def get_supabase() -> Client:
    global _supabase

    if _supabase is not None:
        return _supabase

    supabase_url = os.environ.get("SUPABASE_URL")
    supabase_key = os.environ.get("SUPABASE_PUBLISHABLE_KEY")
    missing = [
        name
        for name, value in (
            ("SUPABASE_URL", supabase_url),
            ("SUPABASE_PUBLISHABLE_KEY", supabase_key),
        )
        if not value
    ]
    if missing:
        raise RuntimeError(
            "Missing required environment variables: " + ", ".join(missing)
        )

    _supabase = create_client(supabase_url, supabase_key)
    return _supabase


@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    return response


def supabase_error(error: APIError):
    status = 500
    if error.code in ("23505", "P0001"):
        status = 409
    elif error.code == "23503":
        status = 400
    elif error.code in ("PGRST116", "P0002"):
        status = 404

    return jsonify({
        "error": error.message or "Supabase request failed",
        "code": error.code,
    }), status


@app.route('/')
def index():
    try:
        response = get_supabase().table('users').select("*").execute()
    except APIError as error:
        return supabase_error(error)

    users = response.data

    html = '<h1>Users</h1><ul>'
    for user in users:
        html += f'<li>{user["email"]}</li>'
    html += '</ul>'

    return html


@app.route('/api/events', methods=['GET'])
def get_events():
    try:
        response = get_supabase().table('events').select("*").execute()
    except APIError as error:
        return supabase_error(error)

    return jsonify(response.data)


@app.route('/api/users', methods=['GET'])
def get_users():
    try:
        response = get_supabase().table('users').select("*").order("email").execute()
    except APIError as error:
        return supabase_error(error)
    return jsonify(response.data)


@app.route('/api/events', methods=['POST'])
def create_event():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON request body is required"}), 400
    try:
        response = get_supabase().table('events').insert(payload).select("*").execute()
    except APIError as error:
        return supabase_error(error)
    if not response.data:
        return jsonify({"error": "Event was not created"}), 500
    return jsonify(response.data[0]), 201


@app.route('/api/events/<event_id>', methods=['PUT', 'PATCH'])
def update_event(event_id):
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or not payload:
        return jsonify({"error": "A non-empty JSON request body is required"}), 400
    try:
        def update_row():
            return (get_supabase().table('events').update(payload).select("*")
                    .eq("id", event_id).execute())

        if "status" in payload:
            with registration_lock(event_id):
                response = update_row()
        else:
            response = update_row()
    except APIError as error:
        return supabase_error(error)
    if not response.data:
        return jsonify({"error": "Event not found"}), 404
    return jsonify(response.data[0])


@app.route('/api/events/<event_id>', methods=['DELETE'])
def delete_event(event_id):
    try:
        registrations = (get_supabase().table('registrations').select("id")
                         .eq("event_id", event_id).execute())
        if registrations.data:
            (get_supabase().table('registrations').delete()
             .eq("event_id", event_id).execute())
        response = (get_supabase().table('events').delete().select("*")
                    .eq("id", event_id).execute())
    except APIError as error:
        return supabase_error(error)
    if not response.data:
        return jsonify({"error": "Event not found"}), 404
    return jsonify({"deleted": True, "event": response.data[0]})


@app.route('/api/events/<event_id>', methods=['GET'])
def get_event(event_id):
    try:
        response = (
            get_supabase().table('events')
            .select("*")
            .eq("id", event_id)
            .execute()
        )
    except APIError as error:
        return supabase_error(error)

    if not response.data:
        return jsonify({"error": "Event not found"}), 404

    return jsonify(response.data[0])


@app.route('/api/registrations', methods=['POST'])
def create_registration():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON request body is required"}), 400

    user_id = payload.get("user_id")
    event_id = payload.get("event_id")
    if not isinstance(user_id, str) or not user_id.strip():
        return jsonify({"error": "user_id is required"}), 400
    if not isinstance(event_id, str) or not event_id.strip():
        return jsonify({"error": "event_id is required"}), 400

    client = get_supabase()
    try:
        response = client.rpc("register_for_event", {
            "p_user_id": user_id, "p_event_id": event_id,
        }).execute()
    except APIError as error:
        if error.code != "PGRST202":
            return supabase_error(error)
        # Keep registration usable if the optional database function has not
        # been installed yet. The per-event lock prevents same-process races;
        # the SQL function remains required when running multiple API workers.
        with registration_lock(event_id):
            try:
                event_result = (client.table('events').select("id,capacity,status")
                                .eq("id", event_id).execute())
                if not event_result.data:
                    return jsonify({"error": "Event not found"}), 404
                event = event_result.data[0]
                if str(event.get("status") or "open").lower() in ("closed", "cancelled", "canceled"):
                    return jsonify({"error": "Registration is closed for this event"}), 409
                existing = (client.table('registrations').select("id,user_id")
                            .eq("event_id", event_id).execute()).data or []
                if any(str(item.get("user_id")) == user_id for item in existing):
                    return jsonify({"error": "You are already registered for this event"}), 409
                capacity = event.get("capacity")
                if capacity is not None and len(existing) >= int(capacity):
                    return jsonify({"error": "This event is full"}), 409
                response = (client.table('registrations')
                            .insert({"user_id": user_id, "event_id": event_id})
                            .select("*").execute())
            except APIError as fallback_error:
                return supabase_error(fallback_error)
    data = response.data
    if isinstance(data, list):
        data = data[0] if data else None
    if not data:
        return jsonify({"error": "Registration was not created"}), 500
    return jsonify(data), 201


@app.route('/api/registrations/<registration_id>', methods=['DELETE'])
def delete_registration(registration_id):
    client = get_supabase()
    try:
        response = client.rpc("cancel_registration", {
            "p_registration_id": registration_id,
        }).execute()
    except APIError as error:
        if error.code != "PGRST202":
            return supabase_error(error)
        try:
            registration = (client.table('registrations').select("id,event_id")
                            .eq("id", registration_id).execute())
            if not registration.data:
                return jsonify({"error": "Registration not found"}), 404
            event_id = str(registration.data[0]["event_id"])
            with registration_lock(event_id):
                response = (client.table('registrations').delete().select("*")
                            .eq("id", registration_id).execute())
        except APIError as fallback_error:
            return supabase_error(fallback_error)
    data = response.data
    if isinstance(data, list):
        data = data[0] if data else None
    if not data:
        try:
            still_exists = (client.table('registrations').select("id")
                            .eq("id", registration_id).execute())
        except APIError as error:
            return supabase_error(error)
        if still_exists.data:
            return jsonify({
                "error": "Supabase blocked cancellation. Run the registrations DELETE policy in backend/registration_functions.sql."
            }), 403
        return jsonify({"error": "Registration not found"}), 404
    return jsonify(data)


@app.route('/api/me/registrations', methods=['GET'])
def get_my_registrations():
    user_id = request.args.get("user_id")
    if not user_id:
        return jsonify({"error": "user_id query parameter is required"}), 400

    try:
        response = (
            get_supabase().table('registrations')
            .select("*, events(*)")
            .eq("user_id", user_id)
            .execute()
        )
    except APIError as error:
        return supabase_error(error)

    return jsonify(response.data)


@app.route('/api/events/<event_id>/registrations', methods=['GET'])
def get_event_registrations(event_id):
    try:
        response = (
            get_supabase().table('registrations')
            .select("*, users(*)")
            .eq("event_id", event_id)
            .execute()
        )
    except APIError as error:
        return supabase_error(error)

    return jsonify(response.data)


@app.route('/healthz', methods=['GET'])
def health():
    return jsonify({"status": "ok"})


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=int(os.environ.get('PORT', '5000')))
