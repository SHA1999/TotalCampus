"""Unix CLI. The school directory is also the local management boundary."""

import argparse
import fcntl
import json
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path

from .worker import CONTROL, snapshot


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError(message)


def connect():
    client = socket.socket(socket.AF_UNIX)
    client.settimeout(10)
    try:
        client.connect(CONTROL)
        return client
    except (FileNotFoundError, ConnectionRefusedError):
        client.close()
        return None


def start():
    worker = subprocess.Popen(
        [sys.executable, "-I", str(Path(__file__).resolve().with_name("worker.py"))],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    for _ in range(100):
        if client := connect():
            return client
        if worker.poll() is not None:
            break
        time.sleep(0.03)
    raise RuntimeError("School proxy failed to start")


def main():
    parser = Parser()
    parser.add_argument("--state", type=Path, required=True)
    parser.add_argument("command", choices=("deploy", "rollback", "status", "stop"))
    parser.add_argument("school")
    parser.add_argument("version", nargs="?")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", args.school):
        raise ValueError("Invalid school slug")
    if args.command == "deploy":
        if (
            not re.fullmatch(
                r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", args.version or ""
            )
            or len(args.version) > 64
        ):
            raise ValueError("Expected version x.y.z")
    elif args.version is not None:
        raise ValueError("Only deploy takes a version")

    directory = args.state / args.school
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    if directory.is_symlink():
        raise ValueError("School directory cannot be a symlink")
    os.chdir(directory)
    with open("command.lock", "a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return snapshot(error="Another operation is in progress")
        client = connect()
        if not client:
            if args.command in ("status", "stop"):
                return snapshot()
            if args.command == "rollback" and not snapshot()["previous"]:
                return snapshot(error="No previous release")
            client = start()
        with client, client.makefile("rb") as stream:
            client.sendall(json.dumps([args.command, args.version]).encode() + b"\n")
            return json.loads(stream.readline(16384))


if __name__ == "__main__":
    os.umask(0o077)
    try:
        result = main()
    except (OSError, ValueError, RuntimeError, KeyError) as exc:
        result = {
            "version": None,
            "previous": None,
            "active": None,
            "running": False,
            "url": None,
            "steps": [],
            "error": str(exc),
        }
    print(json.dumps(result))
    sys.exit(int("error" in result))
