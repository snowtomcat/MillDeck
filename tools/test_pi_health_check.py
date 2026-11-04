"""Checks health classification and partial-evidence handling without Pi access."""
import importlib.util
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("pi_health", Path(__file__).with_name("pi-health-check.py"))
health = importlib.util.module_from_spec(spec)
spec.loader.exec_module(health)


def baseline():
    data = {name: {"status": "ok", "output": ""} for name in
            ("pi_throttled", "http_localhost", "boot_cmdline", "pi_temperature", "memory", "disk_space")}
    data["pi_throttled"]["output"] = "throttled=0x0"
    data["http_localhost"]["output"] = "code=200 total=0.002"
    for service in health.SERVICES:
        data["service_" + service] = {"status": "ok", "output": "LoadState=loaded\nActiveState=active\nNRestarts=0"}
    return data


class HealthTests(unittest.TestCase):
    def test_session_and_credentials_redacted(self):
        text = health.redact('Session ' + 'a' * 32 + ' token=secret Authorization: Bearer secret2 password=secret3')
        self.assertNotIn('a' * 32, text)
        self.assertNotIn('secret', text)

    def test_missing_check_is_unknown(self):
        data = baseline()
        data["wifi_link"] = {"status": "unavailable", "output": "missing"}
        self.assertIn(("UNKNOWN", "wifi_link", "Check incomplete: unavailable"), health.findings(data))

    def test_inactive_and_restart_are_warnings(self):
        data = baseline()
        data["service_duetwebserver"]["output"] = "LoadState=loaded\nActiveState=failed\nNRestarts=2"
        self.assertEqual(2, sum(level == "WARN" and name == "duetwebserver" for level, name, _ in health.findings(data)))

    def test_historical_throttle_warns(self):
        data = baseline()
        data["pi_throttled"]["output"] = "throttled=0x10000"
        self.assertTrue(any(level == "WARN" and name == "power/thermal" for level, name, _ in health.findings(data)))

    def test_restricted_journal_not_clean(self):
        data = baseline()
        data["kernel_journal"] = {"status": "ok", "output": "Hint: You are currently not seeing messages from other users"}
        self.assertTrue(any(level == "UNKNOWN" and name == "kernel_journal" for level, name, _ in health.findings(data)))

    def test_hot_full_low_memory(self):
        data = baseline()
        data["pi_temperature"]["output"] = "temp=82.0'C"
        data["memory"]["output"] = "Mem: 4000 3600 100 0 300 200"
        data["disk_space"]["output"] = "/dev/test 100G 95G 5G 95% /"
        warnings = {name for level, name, _ in health.findings(data) if level == "WARN"}
        self.assertTrue({"temperature", "memory", "storage"}.issubset(warnings))

    def test_real_command_and_missing_binary(self):
        self.assertEqual("ok", health.run([sys.executable, "-c", "print('snapshot')"])["status"])
        self.assertEqual("unavailable", health.run(["dwccnc_nonexistent_health_binary"])["status"])


if __name__ == "__main__":
    unittest.main()
