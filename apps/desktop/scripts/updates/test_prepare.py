"""Candidate assembly tests. Cryptographic verification uses upstream vectors in Rust tests."""
import argparse
import base64
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import prepare


class CandidateTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix="focusnook-package-test-")
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.windows = self.root / "FocusNook_0.1.17_x64-setup.exe"
        self.windows.write_bytes(b"MZ synthetic test package")
        self.android = self.root / "FocusNook_0.1.17.apk"
        self.android.write_bytes(b"synthetic APK")
        self.output = self.root / "candidate"

    def arguments(self, **changes):
        args = dict(version="0.1.17", windows=str(self.windows), arch="x86_64",
                    android=str(self.android), store_url="https://www.rustore.ru/catalog/app/com.proanima.focusnook",
                    valid_days=30, output=str(self.output))
        args.update(changes)
        return argparse.Namespace(**args)

    def test_payload_hashes_both_artifacts_and_keeps_store_separate(self):
        prepare.payload(self.arguments())
        manifest = json.loads((self.output / "focusnook-update.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["app"], prepare.APP_ID)
        self.assertEqual(set(manifest["platforms"]), {"windows-x86_64", "android-universal", "android-store"})
        item = manifest["platforms"]["windows-x86_64"]
        self.assertEqual(item["size"], self.windows.stat().st_size)
        self.assertEqual(len(item["sha256"]), 64)
        with self.assertRaises(ValueError):
            prepare.payload(self.arguments())

    def test_rejects_prerelease_insecure_store_and_oversize(self):
        for value in ["0.1.17-beta.1", "v0.1.17", "01.1.17", "1.2"]:
            with self.assertRaises(ValueError):
                prepare.version(value)
        for url in ["http://www.rustore.ru/catalog/app/com.proanima.focusnook",
                    "https://www.rustore.ru.evil.test/catalog/app/com.proanima.focusnook",
                    "https://www.rustore.ru/catalog/app/other"]:
            with self.assertRaises(ValueError):
                prepare.store_url(url)
        self.output.mkdir()
        with patch.object(prepare, "MAX_PACKAGE", 1), self.assertRaises(ValueError):
            prepare.package(self.windows, self.output, "0.1.17", "windows")

    def test_assemble_preserves_exact_signed_payload_for_hub_rewriting(self):
        prepare.payload(self.arguments())
        payload = self.output / "focusnook-update.json"
        original = payload.read_bytes()
        for file in [payload, self.output / self.windows.name, self.output / self.android.name]:
            Path(str(file) + ".sig").write_text("synthetic-signature", encoding="utf-8")
        # Only packaging is mocked; production assembly always invokes minisign.
        with patch.dict(os.environ, {"FOCUSNOOK_UPDATE_PUBLIC_KEY": "fixture"}), \
                patch.object(prepare, "raw_public_key", return_value="fixture"), \
                patch.object(prepare, "verify_signature") as verifier:
            prepare.assemble(argparse.Namespace(output=str(self.output), minisign="minisign"))
            self.assertEqual(verifier.call_count, 3)
        wrapper = json.loads((self.output / "latest.json").read_bytes())
        self.assertEqual(base64.b64decode(wrapper["focusnook"]["payload"]), original)
        self.assertNotIn("android-store", wrapper["platforms"])

    def test_assemble_rejects_a_package_changed_after_payload(self):
        prepare.payload(self.arguments())
        payload = self.output / "focusnook-update.json"
        Path(str(payload) + ".sig").write_text("synthetic-signature", encoding="utf-8")
        (self.output / self.android.name).write_bytes(b"changed")
        # JSON map order tests Android after Windows; supply its separate signature.
        Path(str(self.output / self.windows.name) + ".sig").write_text("synthetic-signature", encoding="utf-8")
        with patch.dict(os.environ, {"FOCUSNOOK_UPDATE_PUBLIC_KEY": "fixture"}), \
                patch.object(prepare, "raw_public_key", return_value="fixture"), \
                patch.object(prepare, "verify_signature"), self.assertRaisesRegex(ValueError, "Package changed"):
            prepare.assemble(argparse.Namespace(output=str(self.output), minisign="minisign"))
        self.assertFalse((self.output / "latest.json").exists())

    def test_wrong_signer_fails_closed(self):
        with patch.object(prepare.subprocess, "run", return_value=argparse.Namespace(returncode=1)):
            with self.assertRaisesRegex(ValueError, "signature did not verify"):
                prepare.verify_signature(self.windows, base64.b64encode(b"synthetic").decode(), "fixture", "minisign")


if __name__ == "__main__":
    unittest.main()
