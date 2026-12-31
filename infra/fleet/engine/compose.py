"""Single-VM Docker Compose pilot. The proxy is a separate foreground process."""

import argparse
import fcntl
import hashlib
import json
import os
import re
import select
import socket
import socketserver
import subprocess
import time
from http.client import HTTPException
from pathlib import Path

from .worker import HOST, request

ROUTE = Path("route.json")
LISTENER = Path("port")


def read():
    return json.loads(ROUTE.read_text()) if ROUTE.exists() else {}


def publish(route):
    temp = ROUTE.with_suffix(".tmp")
    temp.write_text(json.dumps(route))
    temp.replace(ROUTE)


class Relay(socketserver.BaseRequestHandler):
    def handle(self):
        try:
            port = read().get("port")
            if port:
                with socket.create_connection((HOST, port), timeout=5) as upstream:
                    self.request.settimeout(5)
                    peers = {self.request: upstream, upstream: self.request}
                    while ready := select.select(list(peers), [], [], 60)[0]:
                        for src in ready:
                            data = src.recv(65536)
                            if not data:
                                return
                            peers[src].sendall(data)
        except OSError:
            return


def serve(port):
    with open("proxy.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        with socketserver.ThreadingTCPServer((HOST, port), Relay) as server:
            server.daemon_threads = True
            LISTENER.write_text(str(server.server_address[1]))
            try:
                server.serve_forever()
            finally:
                LISTENER.unlink(missing_ok=True)


def compose(*args):
    namespace = hashlib.sha256(os.fsencode(Path.cwd())).hexdigest()[:20]
    return subprocess.check_output(
        [
            "docker",
            "compose",
            "-p",
            "campus-" + namespace,
            "-f",
            "slots.json",
            *args,
        ],
        text=True,
        timeout=60,
    ).strip()


def healthy(port):
    for _ in range(20):
        try:
            if request(port)[0] == 200:
                return
        except (HTTPException, OSError):
            pass
        time.sleep(0.2)
    raise RuntimeError("Health check failed")


def apply(args):
    old = read()
    if args.action == "status":
        return old
    if args.action == "stop":
        if Path("slots.json").exists():
            compose("down", "--timeout", "3")
        publish({})
        return {}
    listener = int(LISTENER.read_text())
    if args.action == "rollback":
        release = old.get("previous")
        if not release:
            raise ValueError("No previous release")
    else:
        release = {"version": args.version, "image": args.image}
    if old.get("current") == release:
        healthy(listener)
        return old
    color = "green" if old.get("active") == "blue" else "blue"
    slots = {color: release}
    if old:
        slots[old["active"]] = old["current"]
    services = {
        name: {
            "image": item["image"],
            "pull_policy": "never",
            "ports": ["127.0.0.1::8000"],
            "environment": {"VERSION": item["version"]},
            "read_only": True,
            "cap_drop": ["ALL"],
            "security_opt": ["no-new-privileges:true"],
        }
        for name, item in slots.items()
    }
    Path("slots.json").write_text(json.dumps({"services": services}))
    try:
        compose("up", "-d", "--no-deps", "--force-recreate", color)
        host, port = compose("port", color, "8000").rsplit(":", 1)
        if host != HOST:
            raise RuntimeError("Unexpected published host")
        healthy(int(port))
        new = {
            "active": color,
            "current": release,
            "previous": old.get("current"),
            "port": int(port),
        }
        publish(new)
        healthy(listener)
        return new
    except BaseException:
        publish(old)
        compose("rm", "-s", "-f", color)
        raise


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--state", required=True, type=Path)
    actions = parser.add_subparsers(dest="action", required=True)
    for action in ("deploy", "rollback", "stop", "serve", "status"):
        sub = actions.add_parser(action)
        sub.add_argument("school")
        if action == "serve":
            sub.add_argument("port", type=int)
        if action == "deploy":
            sub.add_argument("version")
            sub.add_argument("image")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", args.school):
        parser.error("Invalid school")
    if args.action == "deploy" and not (
        re.fullmatch(r"sha256:[a-f0-9]{64}", args.image)
        and re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", args.version)
    ):
        parser.error("Expected version x.y.z and local sha256 image ID")
    os.umask(0o077)
    directory = args.state / "compose" / args.school
    directory.mkdir(parents=True, exist_ok=True)
    os.chdir(directory)
    if args.action == "serve":
        serve(args.port)
    else:
        with open("deploy.lock", "a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            print(json.dumps(apply(args)))


if __name__ == "__main__":
    main()
