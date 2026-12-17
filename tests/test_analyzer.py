"""Independent fixtures for the static discovery tool. No Frappe install is needed."""
import json
from pathlib import Path
import tempfile
import unittest

from tools.analyze import describe


class Inventory(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "example.json"

    def test_references_and_controller_names(self):
        self.path.write_text(json.dumps({
            "doctype": "DocType", "name": "Applicant", "istable": 1,
            "fields": [
                {"fieldname": "owner", "fieldtype": "Link", "options": "User", "reqd": 1},
                {"fieldname": "target", "fieldtype": "Dynamic Link", "options": "target_type"},
                {"fieldname": "label", "fieldtype": "Data"},
            ],
            "permissions": [{"role": "Teacher"}, {"role": "Teacher"}],
        }))
        self.path.with_suffix(".py").write_text(
            "raise RuntimeError('never execute upstream code')\n"
            "@frappe.whitelist()\nasync def extend(): pass\n"
            "@not_whitelisted()\ndef other(): pass\n"
            "class Applicant:\n    def on_submit(self): pass\n"
        )
        result = describe(self.path)
        self.assertEqual(result["required"], ["owner"])
        self.assertTrue(result["child"])
        self.assertEqual(result["roles"], ["Teacher"])
        self.assertEqual(result["hooks"], ["extend", "on_submit"])
        self.assertEqual(result["fields"], 3)
        self.assertEqual([f["kind"] for f in result["links"]], ["Link", "Dynamic Link"])

    def test_ignores_non_doctypes(self):
        for value in ([], {"doctype": "User"}):
            self.path.write_text(json.dumps(value))
            self.assertIsNone(describe(self.path))

    def test_source_syntax_issue_is_explicit(self):
        self.path.write_text('{"doctype":"DocType","name":"Example"}')
        self.path.with_suffix(".py").write_text("invalid syntax")
        self.assertEqual(describe(self.path)["hooks"], ["unparsed"])


if __name__ == "__main__":
    unittest.main()
