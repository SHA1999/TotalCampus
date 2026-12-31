"""Single-operator, loopback-only integration harness for the fleet engine."""

import argparse
import datetime
import json
import re
import secrets
import socket
import sqlite3
import subprocess
import sys
import threading
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from engine.worker import CONTROL, STATE

ROOT = Path(__file__).resolve().parent
HOME = ROOT.parents[1] / ".local" / "fleet"
RELEASES = ["1.0.0", "1.1.0", "1.2.0"]
ASSETS = {
    "index.html": "text/html",
    "fleet.js": "text/javascript",
    "fleet.css": "text/css",
}
TOKEN = secrets.token_hex(32)
LOCK = threading.Lock()
DOCKER = None
SLUG = r"[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?"
LABEL = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"


def connect():
    db = sqlite3.connect(HOME / "inventory.sqlite")
    db.row_factory = sqlite3.Row
    return db


def init():
    HOME.mkdir(mode=0o700, parents=True, exist_ok=True)
    with closing(connect()) as db, db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS schools(
                id TEXT PRIMARY KEY, name TEXT, domain TEXT UNIQUE, branches INTEGER);
            CREATE TABLE IF NOT EXISTS events(
                school TEXT, action TEXT, version TEXT, status TEXT, time TEXT, steps TEXT);
            INSERT OR IGNORE INTO schools VALUES
                ('maple','Maple Grove School','maple.test',3),
                ('cedar','Cedar School','cedar.test',100);
        """)


def engine(action, school, *args):
    if DOCKER:
        return DOCKER.run(action, school, *args)
    run = subprocess.run(
        [
            sys.executable,
            "-m",
            "engine",
            "--state",
            str(HOME / "slots"),
            action,
            school,
            *args,
        ],
        cwd=ROOT,
        check=False,
        capture_output=True,
        timeout=30,
        text=True,
    )
    try:
        result = json.loads(run.stdout)
    except ValueError as exc:
        raise RuntimeError("Engine unavailable") from exc
    if run.returncode and not result.get("error"):
        raise RuntimeError("Engine command failed")
    return result


def inspect_school(school):
    if DOCKER:
        return DOCKER.status(school)
    # Read live status without starting one Python process per row.
    directory = HOME / "slots" / school
    try:
        with socket.socket(socket.AF_UNIX) as channel:
            channel.settimeout(0.5)
            channel.connect(str(directory / CONTROL))
            channel.sendall(b'["status",null]\n')
            with channel.makefile("rb") as stream:
                return json.loads(stream.readline(16384))
    except (FileNotFoundError, ConnectionRefusedError):
        try:
            return json.loads((directory / STATE).read_text())
        except FileNotFoundError:
            return {}
        except (OSError, ValueError):
            return {"error": "Invalid local release state"}
    except (OSError, ValueError):
        return {"error": "Unavailable"}


def state(db):
    schools = []
    for row in db.execute("SELECT * FROM schools ORDER BY rowid"):
        info = inspect_school(row["id"])
        health = (
            "Online"
            if info.get("running")
            else "Offline"
            if info.get("version") or info.get("error")
            else "Pending"
        )
        schools.append(
            dict(row)
            | {k: info.get(k) for k in ("version", "active", "previous")}
            | {"health": health}
        )
    events = [
        dict(r) | {"steps": json.loads(r["steps"])}
        for r in db.execute("SELECT * FROM events ORDER BY rowid DESC LIMIT 100")
    ]
    return {
        "schools": schools,
        "events": events,
        "releases": RELEASES,
        "csrf": TOKEN,
        "backend": "Docker Compose" if DOCKER else "HTTP fixtures",
    }


def register(db, data):
    school, name, domain, branches = (
        data.get(k) for k in ("id", "name", "domain", "branches")
    )
    if not (
        all(isinstance(s, str) for s in (school, name, domain))
        and re.fullmatch(SLUG, school)
        and 1 <= len(name.strip()) <= 80
        and len(domain) <= 253
        and re.fullmatch(rf"({LABEL}\.)+test", domain)
        and type(branches) is int
        and 1 <= branches <= 10000
    ):
        return 400, {
            "error": "Check the school ID, name, .test domain and branch count."
        }
    try:
        db.execute(
            "INSERT INTO schools VALUES (?,?,?,?)",
            (school, name.strip(), domain, branches),
        )
    except sqlite3.IntegrityError:
        return 409, {"error": "School ID or domain already registered."}
    return 201, {"ok": True}


def mutate(db, path, data):
    if path == "/api/schools":
        return register(db, data)
    match = re.fullmatch(rf"/api/schools/({SLUG})/(deploy|rollback)", path)
    if (
        not match
        or not db.execute("SELECT 1 FROM schools WHERE id=?", (match[1],)).fetchone()
    ):
        return 404, {"error": "Unknown school or operation."}
    school, action = match.groups()
    current = engine("status", school)
    if current.get("error") or data.get("expected", False) != current.get("version"):
        return 409, {"error": "School state changed. Refresh before retrying."}
    target = data.get("version") if action == "deploy" else current.get("previous")
    if target not in RELEASES or (
        target == current.get("version") and current.get("running")
    ):
        return 400, {"error": "Choose a different available release."}
    now = datetime.datetime.now(datetime.UTC).isoformat()
    job = db.execute(
        "INSERT INTO events VALUES (?,?,?,?,?,?)",
        (school, action, target, "Running", now, "[]"),
    ).lastrowid
    db.commit()
    try:
        result = engine(action, school, *([target] if action == "deploy" else []))
    except (RuntimeError, subprocess.TimeoutExpired, OSError):
        result = {
            "error": "Engine result unknown. Check school status before retrying."
        }
    error = result.get("error")
    steps = result.get("steps", []) + ([error] if error else [])
    db.execute(
        "UPDATE events SET status=?, steps=? WHERE rowid=?",
        ("Failed" if error else "Success", json.dumps(steps), job),
    )
    return (409, {"error": error}) if error else (200, {"ok": True})


class Console(BaseHTTPRequestHandler):
    def reply(self, status, data, mime="application/json"):
        body = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        )
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def dispatch(self):
        host = f"127.0.0.1:{self.server.server_port}"
        if (
            self.headers.get("Host") != host
            or self.headers.get("Origin", "http://" + host) != "http://" + host
        ):
            return self.reply(403, {"error": "Local access only."})
        try:
            if self.command == "GET":
                asset = self.path[1:] or "index.html"
                if asset in ASSETS:
                    return self.reply(
                        200, (ROOT / "public" / asset).read_bytes(), ASSETS[asset]
                    )
                if self.path != "/api/state":
                    return self.reply(404, {"error": "Unknown path."})
                with closing(connect()) as db:
                    return self.reply(200, state(db))
            if self.headers.get("X-CSRF-Token") != TOKEN:
                return self.reply(403, {"error": "Reload the console to continue."})
            size = int(self.headers.get("Content-Length", 0))
            if (
                not 0 < size <= 4096
                or self.headers.get_content_type() != "application/json"
            ):
                raise ValueError
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                return self.reply(400, {"error": "Expected a JSON object."})
            with LOCK, closing(connect()) as db, db:
                response = mutate(db, self.path, data)
            self.reply(*response)
        except (ValueError, RecursionError):
            self.reply(400, {"error": "Invalid JSON request."})
        except (sqlite3.Error, RuntimeError, subprocess.TimeoutExpired, OSError):
            self.reply(503, {"error": "Fleet service unavailable."})

    do_GET = do_POST = dispatch


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=7310)
    parser.add_argument("--stop-schools", action="store_true")
    parser.add_argument("--docker-sample", metavar="IMAGE_ID")
    args = parser.parse_args()
    if args.docker_sample:
        from docker_lab import DockerLab

        HOME = HOME.with_name("fleet-docker")
        DOCKER = DockerLab(HOME, args.docker_sample)
    init()
    if args.stop_schools:
        with closing(connect()) as db:
            for row in db.execute("SELECT id FROM schools"):
                print(row["id"], engine("stop", row["id"]))
    else:
        with ThreadingHTTPServer(("127.0.0.1", args.port), Console) as server:
            print(f"http://127.0.0.1:{server.server_port}", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
