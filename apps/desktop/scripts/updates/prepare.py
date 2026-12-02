"""Prepare/verify a local Hub-compatible update candidate. Never publish or create keys."""
import argparse
import base64
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
from urllib.parse import urlparse

MAX_PACKAGE = 160 * 1024 * 1024
HUB = "https://hub.proanima.net"
APP_ID = "com.proanima.focusnook"


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(64 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def version(value):
    if not re.fullmatch(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)", value):
        raise ValueError("Expected a stable X.Y.Z version")
    return value


def package(path, output, release, kind):
    source = Path(path).resolve(strict=True)
    if not re.fullmatch(r"[A-Za-z0-9_.-]+", source.name):
        raise ValueError("Use an ASCII release asset filename without spaces")
    expected_extension = ".exe" if kind == "windows" else ".apk"
    if source.suffix != expected_extension or not 0 < source.stat().st_size <= MAX_PACKAGE:
        raise ValueError("Wrong package type or size (maximum 160 MiB)")
    destination = output / source.name
    if destination.exists() and destination.resolve() != source:
        raise ValueError("Candidate already contains this asset; use a new directory")
    if destination.resolve() != source:
        shutil.copyfile(source, destination)
    return {"url": f"{HUB}/v1/focusnook/download/{release}/{source.name}",
            "size": destination.stat().st_size,
            "sha256": sha256(destination),
            "kind": kind}


def store_url(value):
    parsed = urlparse(value)
    secure = parsed.scheme == "https" and not parsed.username and not parsed.password and not parsed.fragment and parsed.port in (None, 443)
    allowed = ((parsed.hostname == "www.rustore.ru" and parsed.path == f"/catalog/app/{APP_ID}")
               or (parsed.hostname == "appgallery.huawei.com" and parsed.path.startswith("/app/"))
               or (parsed.hostname == "play.google.com" and parsed.path == "/store/apps/details"
                   and f"id={APP_ID}" in parsed.query.split("&")))
    if not secure or not allowed:
        raise ValueError("Expected this app's HTTPS store listing URL")
    return value


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def payload(args):
    release = version(args.version)
    output = Path(args.output).resolve()
    output.mkdir(parents=True, exist_ok=True)
    if (output / "focusnook-update.json").exists():
        raise ValueError("Payload already exists; use a fresh candidate directory")
    platforms = {f"windows-{args.arch}": package(args.windows, output, release, "windows")}
    if args.android:
        platforms["android-universal"] = package(args.android, output, release, "manual")
    if args.store_url:
        platforms["android-store"] = {"url": store_url(args.store_url), "size": 0, "sha256": "", "kind": "store"}
    if not 1 <= args.valid_days <= 90:
        raise ValueError("Manifest validity must be 1 to 90 days")
    write_json(output / "focusnook-update.json", {"schema": 1, "app": APP_ID,
        "channel": "stable", "version": release, "expiresAt": int(time.time()) + args.valid_days * 86400,
        "platforms": platforms})


def raw_public_key(value):
    if value.strip().startswith("untrusted comment:"):
        lines = value.strip().splitlines()
        if len(lines) < 2 or len(base64.b64decode(lines[1], validate=True)) != 42:
            raise ValueError("Invalid FocusNook public key")
        return lines[1]
    decoded = base64.b64decode(value.strip(), validate=True)
    if len(decoded) == 42:
        return value.strip()
    lines = decoded.decode("utf-8").splitlines()
    if len(lines) < 2 or len(base64.b64decode(lines[1], validate=True)) != 42:
        raise ValueError("Invalid FocusNook public key")
    return lines[1]


def verify_signature(file, signature, key, minisign):
    decoded = base64.b64decode(signature.strip(), validate=True)
    # Use minisign's implementation, including trusted-comment verification.
    with tempfile.TemporaryDirectory(prefix="focusnook-verify-") as temporary:
        sig = Path(temporary) / "signature.minisig"
        sig.write_bytes(decoded)
        result = subprocess.run([minisign, "-V", "-m", str(file), "-x", str(sig), "-P", key],
                                capture_output=True, check=False)
        if result.returncode:
            raise ValueError("Candidate signature did not verify against FocusNook public key")


def assemble(args):
    output = Path(args.output).resolve(strict=True)
    path = output / "focusnook-update.json"
    data = path.read_bytes()
    if len(data) > 32 * 1024:
        raise ValueError("Payload is too large")
    manifest = json.loads(data)
    value = os.environ.get("FOCUSNOOK_UPDATE_PUBLIC_KEY", "").strip()
    if not value:
        public_file = getattr(args, "public_key_file", None)
        public_file = Path(public_file) if public_file else Path(__file__).resolve().parents[2] / "src-tauri" / "updates.pub"
        value = public_file.read_text(encoding="utf-8")
    key = raw_public_key(value)
    signature = Path(str(path) + ".sig").read_text(encoding="utf-8").strip()
    verify_signature(path, signature, key, args.minisign)
    platforms = {}
    for target, item in manifest["platforms"].items():
        if item["kind"] == "store":
            continue  # Hub's outer Tauri platform list describes downloadable files only.
        name = urlparse(item["url"]).path.rsplit("/", 1)[-1]
        if not re.fullmatch(r"[A-Za-z0-9_.-]+", name):
            raise ValueError("Unsafe asset filename")
        artifact = output / name
        if artifact.stat().st_size != item["size"] or sha256(artifact) != item["sha256"]:
            raise ValueError("Package changed after preparing payload")
        sig = Path(str(artifact) + ".sig").read_text(encoding="utf-8").strip()
        verify_signature(artifact, sig, key, args.minisign)
        platforms[target] = {"url": item["url"], "signature": sig}
    wrapper = {"version": manifest["version"], "pub_date": datetime.now(timezone.utc).isoformat(),
               "platforms": platforms, "focusnook": {"payload": base64.b64encode(data).decode("ascii"), "signature": signature}}
    encoded = json.dumps(wrapper, separators=(",", ":")).encode("utf-8")
    if len(encoded) > 64 * 1024 or manifest["expiresAt"] <= time.time():
        raise ValueError("Manifest is oversized or expired")
    (output / "latest.json").write_bytes(encoded + b"\n")
    print("Verified local candidate. Upload/promotion have not been performed.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="operation", required=True)
    prepare = actions.add_parser("payload")
    prepare.add_argument("--version", required=True)
    prepare.add_argument("--windows", required=True)
    prepare.add_argument("--arch", choices=("x86_64", "aarch64"), default="x86_64")
    prepare.add_argument("--android")
    prepare.add_argument("--store-url")
    prepare.add_argument("--valid-days", type=int, default=30)
    prepare.add_argument("--output", required=True)
    finish = actions.add_parser("assemble")
    finish.add_argument("--output", required=True)
    finish.add_argument("--minisign", default="minisign")
    finish.add_argument("--public-key-file")
    args = parser.parse_args()
    try:
        (payload if args.operation == "payload" else assemble)(args)
    except (ValueError, OSError, KeyError) as error:
        parser.exit(1, f"Candidate failed: {error}\n")


if __name__ == "__main__":
    main()
