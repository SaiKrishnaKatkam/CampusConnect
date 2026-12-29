import os
from pathlib import Path

from dotenv import load_dotenv  # type: ignore
from flask import Flask, jsonify, request  # type: ignore
from postgrest import APIError  # type: ignore
from supabase import Client, create_client  # type: ignore

load_dotenv(Path(__file__).with_name(".env"))

app = Flask(__name__)

_supabase: Client | None = None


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
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    return response


def supabase_error(error: APIError):
    status = 500
    if error.code == "23505":
        status = 409
    elif error.code == "23503":
        status = 400
    elif error.code == "PGRST116":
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

    try:
        response = (
            get_supabase().table('registrations')
            .insert({
                "user_id": user_id,
                "event_id": event_id,
            })
            .execute()
        )
    except APIError as error:
        return supabase_error(error)

    if not response.data:
        return jsonify({"error": "Registration was not created"}), 500

    return jsonify(response.data[0]), 201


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