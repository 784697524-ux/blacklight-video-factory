import unittest
from unittest.mock import patch
from tools import runtime_doctor as d

def fake_probe(name, args, override=None):
    return {"present": False, "usable": False, "version": None}

class DoctorTest(unittest.TestCase):
    @patch.object(d, "probe", side_effect=fake_probe)
    def test_offline_mode(self, _):
        r=d.report("offline")
        self.assertTrue(r["local_requirements_ok"])
        self.assertEqual(r["opencli_browser_bridge"], "not_checked")
        self.assertFalse(r["paid_or_public_actions"])
    @patch.object(d, "probe", side_effect=fake_probe)
    def test_missing_runtime(self, _):
        self.assertFalse(d.report("native")["local_requirements_ok"])
        self.assertFalse(d.report("opencli")["local_requirements_ok"])
    def test_nonexistent_executable(self):
        self.assertFalse(d.probe("fake", ["--version"], "/nonexistent/fake")["usable"])

if __name__ == "__main__":
    unittest.main()
