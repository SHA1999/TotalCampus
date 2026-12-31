"""Integration tests run the real CLI and request the loopback proxy."""

import fcntl
import json
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen


class DeploymentTest(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.root = Path(root.name)
        for school in ("maple", "cedar"):
            self.addCleanup(self.cli, "stop", school)

    def cli(self, *args, failure=False):
        process = subprocess.run(
            [sys.executable, "-m", "engine", "--state", str(self.root), *args],
            cwd=Path(__file__).resolve().parents[1],
            timeout=8,
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(process.returncode, int(failure), process)
        result = json.loads(process.stdout)
        self.assertEqual("error" in result, failure)
        return result

    def verify(self, url, school, version, color):
        with urlopen(url + "/health", timeout=2) as response:
            self.assertEqual(
                json.load(response),
                {"school": school, "version": version, "active": color},
            )

    def test_switch_retry_isolation_and_restart(self):
        self.assertIsNone(self.cli("status", "maple")["version"])
        self.cli("rollback", "maple", failure=True)
        first = self.cli("deploy", "maple", "1.0.0")
        second = self.cli("deploy", "cedar", "1.0.0")
        self.verify(first["url"], "maple", "1.0.0", "blue")
        self.cli("deploy", "maple", "2.0.0")
        retry = self.cli("deploy", "maple", "2.0.0")
        self.assertEqual(retry["previous"], "1.0.0")
        self.verify(first["url"], "maple", "2.0.0", "green")
        self.verify(second["url"], "cedar", "1.0.0", "blue")
        self.assertFalse(self.cli("stop", "maple")["running"])
        self.assertEqual(self.cli("status", "maple")["version"], "2.0.0")
        restored = self.cli("rollback", "maple")
        self.verify(restored["url"], "maple", "1.0.0", "blue")

    def test_failed_candidate_and_post_switch_write_failure(self):
        first = self.cli("deploy", "maple", "1.0.0")
        rejected = self.cli("deploy", "maple", "0.0.0", failure=True)
        self.assertIn("health", rejected["error"])
        self.verify(first["url"], "maple", "1.0.0", "blue")
        # Force the manifest write to fail after the traffic switch.
        (self.root / "maple" / "release.tmp").mkdir()
        self.cli("deploy", "maple", "2.0.0", failure=True)
        self.verify(first["url"], "maple", "1.0.0", "blue")
        self.assertEqual(self.cli("status", "maple")["version"], "1.0.0")

    def test_traffic_during_switch(self):
        url = self.cli("deploy", "maple", "1.0.0")["url"]
        with ThreadPoolExecutor(max_workers=1) as pool:
            change = pool.submit(self.cli, "deploy", "maple", "1.1.0")
            samples = []
            while not change.done() or len(samples) < 2:
                with urlopen(url, timeout=3) as response:
                    samples.append(json.load(response)["version"])
            change.result()
        self.assertLessEqual(set(samples), {"1.0.0", "1.1.0"})
        self.verify(url, "maple", "1.1.0", "green")

    def test_input_and_exclusion(self):
        for school, version in [
            ("..", "1.0.0"),
            ("-bad", "1.0.0"),
            ("maple", "latest"),
            ("maple", "1.2"),
            ("maple", "1.0.03"),
            ("maple", "1.0.0;"),
        ]:
            self.cli("deploy", school, version, failure=True)
        self.cli("status", "maple")
        with (self.root / "maple" / "command.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            failed = self.cli("deploy", "maple", "1.0.0", failure=True)
            self.assertIn("in progress", failed["error"])
            self.cli("deploy", "cedar", "1.0.0")


if __name__ == "__main__":
    unittest.main()
