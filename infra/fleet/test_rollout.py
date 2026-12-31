import unittest

from rollout import rollout


class RolloutTest(unittest.TestCase):
    def test_pause_and_resume(self):
        keys = [f"school-{i}" for i in range(100)]
        schools = {k: {"id": k, "version": None, "health": "Pending"} for k in keys}
        calls = []

        def call(path, data=None, csrf=None):
            if data is None:
                return {
                    "releases": ["1.0.0"],
                    "schools": list(schools.values()),
                    "csrf": "demo",
                }
            key = path.split("/")[3]
            self.assertEqual(csrf, "demo")
            self.assertEqual(data["expected"], schools[key]["version"])
            calls.append(key)
            if len(calls) == 2:
                raise RuntimeError("unhealthy")
            schools[key].update(version=data["version"], health="Online")

        def wave(apply):
            rollout(call, keys, "1.0.0", apply, emit=lambda message: None)

        wave(False)
        self.assertFalse(calls)
        with self.assertRaisesRegex(RuntimeError, "unhealthy"):
            wave(True)
        self.assertEqual(calls, keys[:2])
        wave(True)
        self.assertEqual(calls[2:], keys[1:])
