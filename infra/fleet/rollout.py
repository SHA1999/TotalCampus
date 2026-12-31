"""Explicit, resumable waves against the loopback console only."""

import argparse
import json
from http.client import HTTPConnection
from urllib.parse import quote


def client(port):
    def call(path, data=None, csrf=None):
        conn = HTTPConnection("127.0.0.1", port, timeout=240)
        try:
            if data is None:
                conn.request("GET", path)
            else:
                conn.request(
                    "POST",
                    path,
                    json.dumps(data),
                    {"Content-Type": "application/json", "X-CSRF-Token": csrf},
                )
            response = conn.getresponse()
            result = json.loads(response.read())
            if response.status != 200:
                raise RuntimeError(result.get("error", "Unexpected response"))
            return result
        finally:
            conn.close()

    return call


def rollout(call, schools, version, apply=False, emit=print):
    snapshot = call("/api/state")
    index = {s["id"]: s for s in snapshot["schools"]}
    if version not in snapshot["releases"]:
        raise ValueError("Unknown release")
    if len(set(schools)) != len(schools) or not set(schools) <= index.keys():
        raise ValueError("School IDs must be unique and registered")
    for school in schools:
        current = index[school]
        if current["health"] == "Offline":
            raise RuntimeError(f"{school} is offline")
        if current["version"] == version:
            emit(f"{school} already on {version}")
            continue
        emit(f"{school} {current['version'] or 'pending'} -> {version}")
        if not apply:
            continue
        call(
            f"/api/schools/{quote(school, safe='')}/deploy",
            {"expected": current["version"], "version": version},
            snapshot["csrf"],
        )
        refreshed = call("/api/state")
        observed = next((s for s in refreshed["schools"] if s["id"] == school), None)
        if (
            not observed
            or observed["health"] != "Online"
            or observed["version"] != version
        ):
            raise RuntimeError(f"{school} failed verification")
        emit(f"{school} verified")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version")
    parser.add_argument("schools", nargs="+")
    parser.add_argument("--port", type=int, default=7310)
    parser.add_argument(
        "--apply", action="store_true", help="Deploy this wave. Default is dry run."
    )
    args = parser.parse_args()
    try:
        rollout(client(args.port), args.schools, args.version, args.apply)
    except (ValueError, RuntimeError, OSError) as exc:
        parser.exit(1, f"Paused. {exc}. Inspect the console before resuming.\n")
