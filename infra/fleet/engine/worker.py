"""Per-school fixture proxy. Only local Unix socket clients can request changes."""

import fcntl
import json
import socket
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

CONTROL = "control.sock"
STATE = Path("release.json")
HOST = "127.0.0.1"


def snapshot(steps=None, url=None, error=None):
    release = (
        json.loads(STATE.read_text())
        if STATE.exists()
        else {"version": None, "previous": None, "active": None}
    )
    return dict(
        **release,
        running=bool(url),
        url=url,
        steps=steps or [],
        **({"error": error} if error else {}),
    )


def request(port):
    conn = HTTPConnection(HOST, port, timeout=1)
    try:
        conn.request("GET", "/health")
        response = conn.getresponse()
        return response.status, response.read()
    finally:
        conn.close()


def serve(answer):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path not in ("/", "/health"):
                self.send_error(404)
                return
            try:
                code, body = answer()
            except (HTTPException, OSError):
                code, body = 502, b'{"error":"Unavailable"}'
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer((HOST, 0), Handler)
    Thread(target=server.serve_forever, args=(0.02,), daemon=True).start()
    return server


def fixture(version, color):
    body = json.dumps(
        {"school": Path.cwd().name, "version": version, "active": color}
    ).encode()
    return serve(lambda: (503 if version == "0.0.0" else 200, body))


def close(server):
    if server:
        server.shutdown()
        server.server_close()


def verify(server, version, color):
    code, data = request(server.server_port)
    if code != 200 or json.loads(data) != {
        "school": Path.cwd().name,
        "version": version,
        "active": color,
    }:
        raise RuntimeError("Release failed health check")


class Router:
    def __init__(self):
        state = snapshot()
        self.target = (
            fixture(state["version"], state["active"]) if state["version"] else None
        )
        self.standby = None
        self.proxy = serve(self.forward)
        self.url = f"http://{HOST}:{self.proxy.server_port}"

    def forward(self):
        target = self.target
        return (
            request(target.server_port) if target else (503, b'{"error":"No release"}')
        )

    def command(self, action, version):
        state = snapshot(url=self.url)
        steps = state["steps"]
        if action == "status":
            return state
        if action == "stop":
            close(self.proxy)
            close(self.standby)
            close(self.target)
            return snapshot(["Stopped school proxy and fixtures"])
        if action == "rollback":
            version = state["previous"]
            if not version:
                return dict(state, error="No previous release")
        if version == state["version"]:
            verify(self.proxy, version, state["active"])
            return dict(state, steps=["Current release verified"])
        color = "green" if state["active"] == "blue" else "blue"
        old = self.target
        candidate = fixture(version, color)
        steps.append(f"Started {color} {version}")
        try:
            verify(candidate, version, color)
            steps.append("Candidate health check passed")
            self.target = candidate
            steps.append(f"Routed traffic to {color}")
            verify(self.proxy, version, color)
            steps.append("Verified response through proxy")
            release = {
                "version": version,
                "active": color,
                "previous": state["version"],
            }
            temp = STATE.with_suffix(".tmp")
            temp.write_text(json.dumps(release))
            temp.replace(STATE)
        except (RuntimeError, HTTPException, OSError, ValueError) as exc:
            self.target = old
            close(candidate)
            steps.append("Kept original route")
            return dict(state, error=str(exc))
        # Retain the previous listener for requests already routed there.
        close(self.standby)
        self.standby = old
        return snapshot(steps, self.url)


def run():
    with open("server.lock", "a") as lock, socket.socket(socket.AF_UNIX) as control:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        router = Router()
        Path(CONTROL).unlink(missing_ok=True)
        control.bind(CONTROL)
        control.listen()
        while True:
            client, _ = control.accept()
            action = None
            with client:
                client.settimeout(5)
                try:
                    with client.makefile("rb") as stream:
                        action, version = json.loads(stream.readline(256))
                    result = router.command(action, version)
                except (ValueError, RuntimeError, HTTPException, OSError) as exc:
                    result = snapshot(url=router.url, error=str(exc))
                if action == "stop":
                    control.close()
                    Path(CONTROL).unlink(missing_ok=True)
                    fcntl.flock(lock, fcntl.LOCK_UN)
                try:
                    client.sendall(json.dumps(result).encode() + b"\n")
                except OSError:
                    pass
                if action == "stop":
                    return


if __name__ == "__main__":
    run()
