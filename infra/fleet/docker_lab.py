"""Optional operator-selected Docker backend for the local console."""

import json
import re
import subprocess
import sys
from http.client import HTTPException
from pathlib import Path

from engine.compose import LISTENER, ROUTE
from engine.worker import request


class DockerLab:
    def __init__(self, root: Path, image: str):
        if not re.fullmatch(r"sha256:[a-f0-9]{64}", image):
            raise ValueError("Provide a full local sample image ID")
        self.root = root
        self.image = image

    def status(self, school):
        folder = self.root / "compose" / school
        if not (folder / ROUTE).exists():
            return {}
        route = json.loads((folder / ROUTE).read_text())
        if not route:
            return {}
        version = route["current"]["version"]
        try:
            code, body = request(int((folder / LISTENER).read_text()))
            running = code == 200 and json.loads(body).get("version") == version
        except (HTTPException, OSError, ValueError, AttributeError):
            running = False
        return {
            "version": version,
            "previous": (route.get("previous") or {}).get("version"),
            "active": route["active"],
            "running": running,
        }

    def run(self, action, school, *args):
        if action == "status":
            return self.status(school)
        extra = [*args, self.image] if action == "deploy" else []
        command = [
            sys.executable,
            "-m",
            "engine.compose",
            "--state",
            str(self.root),
            action,
            school,
            *extra,
        ]
        result = subprocess.run(
            command,
            cwd=Path(__file__).parent,
            timeout=210,
            check=False,
            capture_output=True,
            text=True,
        )
        if result.returncode:
            return {
                "error": "Compose failed. Check Docker, the sample image and the school proxy."
            }
        if action == "stop":
            return {}
        status = self.status(school)
        if not status.get("running"):
            return {
                "error": "Unable to verify the live sample version. Inspect the route."
            }
        return status | {
            "steps": [
                "Compose health check passed",
                f"Verified {status['version']} through the school proxy",
            ]
        }
