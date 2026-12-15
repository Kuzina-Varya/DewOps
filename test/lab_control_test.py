"""Readiness after SSH hardening must not depend on the disabled ubuntu account."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("lab", Path(__file__).resolve().parents[1] / "tools/lab.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)


class HardenedReadinessTest(unittest.TestCase):
    def test_published_address_takes_priority_over_stale_fallback(self):
        with patch.dict(os.environ, {"VM_IP": "192.0.2.50"}):
            self.assertEqual(lab.vm_address({"ipv4": ["192.0.2.20"]}), "192.0.2.20")

    def test_rejects_unsafe_fallback_addresses(self):
        for address in ("", "not-an-address", "127.0.0.1", "0.0.0.0", "224.0.0.1"):
            with self.subTest(address=address), patch.dict(os.environ, {"VM_IP": address}):
                with self.assertRaises(RuntimeError):
                    lab.vm_address({"ipv4": []})

    def check_admin_probe(self, returncode):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            key = root / "id_ed25519"
            known = root / "known_hosts"
            inventory = root / "inventory.yml"
            key.touch()
            known.touch()
            Path(f"{key}.pub").write_text("ssh-ed25519 fake-public-key")
            with patch.object(lab, "KEY", key), patch.object(lab, "KNOWN", known), \
                    patch.object(lab, "INVENTORY", inventory), \
                    patch.dict(os.environ, {"VM_IP": "192.0.2.20", "WSL_WINDOWS_RELAY": "0"}), \
                    patch.object(lab.subprocess, "run", return_value=SimpleNamespace(returncode=returncode)) as probe:
                instance = {"state": "Starting", "ipv4": []}
                if returncode:
                    with self.assertRaisesRegex(RuntimeError, "Cannot verify admin SSH"):
                        lab.refresh_inventory(instance)
                    self.assertFalse(inventory.exists())
                else:
                    lab.refresh_inventory(instance)
                    host = json.loads(inventory.read_text())["all"]["children"]["scraper_hosts"]["hosts"]["quotes"]
                    self.assertEqual(host["ansible_user"], "admin")
                    self.assertEqual(host["ansible_host"], "192.0.2.20")
                args = probe.call_args.args[0]
                self.assertIn("StrictHostKeyChecking=yes", args)
                self.assertIn("admin@192.0.2.20", args)

    def test_starting_vm_requires_successful_pinned_admin_login(self):
        self.check_admin_probe(0)

    def test_failed_or_wrong_host_key_cannot_fall_back_to_ubuntu(self):
        self.check_admin_probe(255)


if __name__ == "__main__":
    unittest.main()
