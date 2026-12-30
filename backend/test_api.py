import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from postgrest import APIError
try:
    from . import app as backend
except ImportError:
    import app as backend


class Query:
    def __init__(self, db, table):
        self.db, self.table = db, table
        self.mode, self.payload, self.filters = "select", None, []

    def select(self, *_): return self
    def order(self, *_): return self
    def eq(self, key, value): self.filters.append((key, value)); return self
    def insert(self, payload): self.mode, self.payload = "insert", payload; return self
    def update(self, payload): self.mode, self.payload = "update", payload; return self
    def delete(self): self.mode = "delete"; return self

    def execute(self):
        rows = self.db[self.table]
        if self.mode == "insert":
            item = {"id": f"new-{len(rows)+1}", **self.payload}
            rows.append(item)
            return type("Result", (), {"data": [item]})()
        matched = [r for r in rows if all(str(r.get(k)) == str(v) for k, v in self.filters)]
        if self.mode == "update":
            for row in matched: row.update(self.payload)
        elif self.mode == "delete":
            for row in matched: rows.remove(row)
        return type("Result", (), {"data": [dict(r) for r in matched]})()


class FakeSupabase:
    def __init__(self):
        self.rpc_missing = False
        self.db = {
            "users": [{"id": "u1", "name": "Student One", "email": "student@example.edu"}],
            "events": [{"id": "e1", "title": "Open workshop", "capacity": 2, "status": "Open", "organizer_id": "u1"}],
            "registrations": [],
        }

    def table(self, name): return Query(self.db, name)

    def rpc(self, name, args):
        if self.rpc_missing:
            raise APIError({"code": "PGRST202", "message": "Function not installed"})
        class Rpc:
            def execute(inner):
                if name == "register_for_event":
                    event = next((e for e in self.db["events"] if e["id"] == args["p_event_id"]), None)
                    if not event: raise APIError({"code": "P0002", "message": "Event not found"})
                    if event["status"].lower() == "closed": raise APIError({"code": "P0001", "message": "Registration is closed for this event"})
                    if any(r["user_id"] == args["p_user_id"] and r["event_id"] == args["p_event_id"] for r in self.db["registrations"]): raise APIError({"code": "23505", "message": "Already registered"})
                    if len([r for r in self.db["registrations"] if r["event_id"] == args["p_event_id"]]) >= event["capacity"]: raise APIError({"code": "P0001", "message": "This event is full"})
                    item = {"id": f"r{len(self.db['registrations'])+1}", "user_id": args["p_user_id"], "event_id": args["p_event_id"]}
                    self.db["registrations"].append(item)
                    return type("Result", (), {"data": item})()
                rows = self.db["registrations"]
                item = next((r for r in rows if r["id"] == args["p_registration_id"]), None)
                if item: rows.remove(item)
                return type("Result", (), {"data": item})()
        return Rpc()


class ApiWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeSupabase()
        self.client = backend.app.test_client()
        self.patch = patch.object(backend, "get_supabase", return_value=self.db)
        self.patch.start()

    def tearDown(self): self.patch.stop()

    def test_student_workflow(self):
        self.assertEqual(self.client.get("/api/users").status_code, 200)
        self.assertEqual(self.client.get("/api/events").json[0]["title"], "Open workshop")
        created = self.client.post("/api/registrations", json={"user_id": "u1", "event_id": "e1"})
        self.assertEqual(created.status_code, 201)
        self.assertEqual(len(self.client.get("/api/me/registrations?user_id=u1").json), 1)
        self.assertEqual(len(self.client.get("/api/events/e1/registrations").json), 1)
        self.assertEqual(self.client.delete(f"/api/registrations/{created.json['id']}").status_code, 200)
        self.assertEqual(len(self.client.get("/api/events/e1/registrations").json), 0)

    def test_registration_guards(self):
        first = self.client.post("/api/registrations", json={"user_id": "u1", "event_id": "e1"})
        self.assertEqual(first.status_code, 201)
        self.assertEqual(self.client.post("/api/registrations", json={"user_id": "u1", "event_id": "e1"}).status_code, 409)
        self.db.db["users"].append({"id": "u2", "name": "Student Two"})
        second = self.client.post("/api/registrations", json={"user_id": "u2", "event_id": "e1"})
        self.assertEqual(second.status_code, 201)
        self.db.db["users"].append({"id": "u3", "name": "Student Three"})
        self.assertEqual(self.client.post("/api/registrations", json={"user_id": "u3", "event_id": "e1"}).status_code, 409)

    def test_fallback_registration_and_simultaneous_capacity(self):
        self.db.rpc_missing = True
        self.db.db["events"][0]["capacity"] = 1
        self.db.db["users"].append({"id": "u2", "name": "Student Two"})

        def register(user_id):
            with backend.app.test_client() as client:
                return client.post("/api/registrations", json={"user_id": user_id, "event_id": "e1"}).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = sorted(pool.map(register, ["u1", "u2"]))
        self.assertEqual(results, [201, 409])
        self.assertEqual(len(self.db.db["registrations"]), 1)

        self.db.db["events"][0]["status"] = "Closed"
        self.assertEqual(register("u2"), 409)
        self.db.db["events"][0]["capacity"] = 3
        self.db.db["events"][0]["status"] = "Closed"
        self.assertEqual(self.client.post("/api/registrations", json={"user_id": "u3", "event_id": "e1"}).status_code, 409)

    def test_organizer_event_workflow(self):
        created = self.client.post("/api/events", json={
            "title": "New event", "description": "An API test", "category": "Workshop",
            "event_date": "2027-01-15", "start_time": "10:00", "end_time": "11:00",
            "location": "Main hall", "capacity": 5, "organizer_id": "u1",
        })
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.json["event_date"], "2027-01-15")
        event_id = created.json["id"]
        self.assertEqual(self.client.put(f"/api/events/{event_id}", json={"title": "Updated event"}).json["title"], "Updated event")
        self.assertEqual(self.client.patch(f"/api/events/{event_id}", json={"status": "Closed"}).json["status"], "Closed")
        self.assertEqual(self.client.delete(f"/api/events/{event_id}").status_code, 200)

    def test_cors_preflight_for_frontend_methods(self):
        response = self.client.options("/api/events/e1", headers={"Origin": "https://campusconnect.vercel.app"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], "*")
        self.assertIn("PATCH", response.headers["Access-Control-Allow-Methods"])
        self.assertIn("DELETE", response.headers["Access-Control-Allow-Methods"])


if __name__ == "__main__":
    unittest.main()
