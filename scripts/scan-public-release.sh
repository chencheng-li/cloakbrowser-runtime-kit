#!/bin/zsh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export CBR_SCAN_ROOT="$ROOT"

python3 - <<'PY'
import os
from pathlib import Path
import re
import sys

root = Path(os.environ["CBR_SCAN_ROOT"])
allowed_literals = {
    "127.0.0.1",
    "localhost",
    "~/.config/cloakbrowser-runtime/keys/",
}
banned_patterns = [
    re.compile(r"\b(DRSN|JGP|REYOUNG|UINEHIOT|ONMALL)\b"),
    re.compile(r"Seller Central", re.IGNORECASE),
    re.compile(r"sellercentral\.amazon", re.IGNORECASE),
    re.compile(r"amazon-login-helper", re.IGNORECASE),
    re.compile(r"\b(?:totp|otp)\b", re.IGNORECASE),
    re.compile(r"unified\.json"),
    re.compile(r"amazon/runtime/browser-state"),
    re.compile(r"RackNerd", re.IGNORECASE),
    re.compile(r"find-generic-password|Keychain", re.IGNORECASE),
    re.compile(r"\.ssh/"),
    re.compile(r"(?<!\d)(?!(127\.0\.0\.1))(?:\d{1,3}\.){3}\d{1,3}(?!\d)"),
]

violations = []
for path in root.rglob("*"):
    if path.is_dir():
        continue
    if any(part in {".git", "node_modules"} for part in path.parts):
        continue
    if path.name == "scan-public-release.sh":
        continue
    blob = path.read_bytes()
    if b"\x00" in blob[:1024]:
        continue
    text = blob.decode("utf-8", errors="ignore")
    for pattern in banned_patterns:
        for match in pattern.finditer(text):
            value = match.group(0)
            if any(value in allowed for allowed in allowed_literals):
                continue
            violations.append((str(path.relative_to(root)), value))

if violations:
    for rel, value in violations:
        print(f"{rel}: {value}")
    sys.exit(1)
print("scan-public-release: clean")
PY
