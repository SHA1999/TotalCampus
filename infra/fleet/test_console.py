import json
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

import console
from rollout import client, rollout


class ConsoleTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.enterContext(patch.object(console, "HOME", Path(temp.name)))
        console.init()
        for school in ("maple", "cedar"):
            self.addCleanup(console.engine, "stop", school)
        self.server = self.enterContext(
            console.ThreadingHTTPServer(("127.0.0.1", 0), console.Console)
        )
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.shutdown)

    def api(self, path="/api/state", data=None, status=200, **headers):
        conn = HTTPConnection(*self.server.server_address, timeout=10)
        try:
            if data is not None:
                headers.setdefault("X-CSRF-Token", console.TOKEN)
                headers["Content-Type"] = "application/json"
                conn.request("POST", path, json.dumps(data), headers)
            else:
                conn.request("GET", path, headers=headers)
            response = conn.getresponse()
            body = json.loads(response.read())
            self.assertEqual(response.status, status, body)
            return body
        finally:
            conn.close()

    def test_isolation_and_transitions(self):
        path = "/api/schools/maple/"
        first = {"expected": None, "version": "1.0.0"}
        self.api(path + "rollback", {"expected": None}, 400)
        self.api(path + "deploy", first)
        self.api(path + "deploy", first, 409)
        self.api(path + "deploy", {"expected": "1.0.0", "version": "1.2.0"})
        self.api("/api/schools/cedar/deploy", first)
        before = self.api()["schools"]
        self.assertEqual([s["active"] for s in before], ["green", "blue"])
        self.api(path + "rollback", {"expected": "1.2.0"})
        after = self.api()
        self.assertEqual(after["schools"][0]["version"], "1.0.0")
        self.assertEqual(before[1], after["schools"][1])
        self.assertEqual(after["events"][0]["action"], "rollback")
        self.assertEqual(len(after["events"]), 4)
        console.engine("stop", "maple")
        self.assertEqual(self.api()["schools"][0]["health"], "Offline")

    def test_inventory_and_guards(self):
        path = "/api/schools"
        data = {"id": "third", "domain": "third.test", "name": "Third", "branches": 3}
        self.api(status=403, Host="evil.test")
        self.api(path, data, 403, Origin="https://other.test")
        self.api(path, data, 403, **{"X-CSRF-Token": ""})
        self.api(path, data, 201)
        self.api(path, data, 409)
        for bad in [{"id": "../bad"}, {"domain": "localhost"}, {"branches": True}]:
            self.api(path, data | bad, 400)
        self.api(path + "/third/deploy", {"version": "latest", "expected": None}, 400)
        self.api(path + "/unknown/deploy", {}, 404)
        self.assertEqual(len(self.api()["schools"]), 3)

    def test_two_school_wave(self):
        call = client(self.server.server_port)
        for _ in range(2):
            rollout(call, ["maple", "cedar"], "1.1.0", True, emit=lambda line: None)
        state = self.api()
        self.assertEqual(len(state["events"]), 2)
        self.assertEqual([s["version"] for s in state["schools"]], ["1.1.0"] * 2)
