#!/bin/zsh
set -euo pipefail

if [[ $# -lt 2 ]]; then
  echo "Usage: build-macos-app.sh <PROFILE_ID> <OUTPUT_APP_PATH>" >&2
  exit 1
fi

PROFILE_ID="$1"
OUTPUT_APP_PATH="$2"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CLI_BIN="${CBR_CLI_PATH:-$REPO_ROOT/dist/cbr}"
LAUNCH_SCRIPT="$SCRIPT_DIR/launch-runtime.sh"
APP_NAME="$(basename "$OUTPUT_APP_PATH" .app)"
CONTENTS_DIR="$OUTPUT_APP_PATH/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
LOG_DIR="$HOME/.local/state/cloakbrowser-runtime/apps"
LOG_PATH="$LOG_DIR/${PROFILE_ID}.log"
CONFIG_PATH="${CBR_PROFILES_CONFIG:-$HOME/.config/cloakbrowser-runtime/profiles.json}"
BUNDLE_ID="$(python3 - "$CONFIG_PATH" "$PROFILE_ID" <<'PY'
import json
import pathlib
import sys

config_path = pathlib.Path(sys.argv[1]).expanduser()
profile_id = sys.argv[2]

try:
    data = json.loads(config_path.read_text())
    profile = data.get("profiles", {}).get(profile_id, {})
    print(profile.get("macos", {}).get("bundleId") or f"com.cloakbrowser.runtime.{profile_id}")
except Exception:
    print(f"com.cloakbrowser.runtime.{profile_id}")
PY
)"

mkdir -p "$LOG_DIR"

if [[ ! -x "$CLI_BIN" ]]; then
  (cd "$REPO_ROOT" && bun run build)
fi

rm -rf "$OUTPUT_APP_PATH"
mkdir -p "$MACOS_DIR" "$RESOURCES_DIR"

cat > "$CONTENTS_DIR/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>${APP_NAME}</string>
  <key>CFBundleDisplayName</key>
  <string>${APP_NAME}</string>
  <key>CFBundleExecutable</key>
  <string>RuntimeLauncher</string>
  <key>CFBundleIdentifier</key>
  <string>${BUNDLE_ID}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>CFBundleShortVersionString</key>
  <string>0.1.0</string>
</dict>
</plist>
EOF

cat > "$MACOS_DIR/RuntimeLauncher" <<EOF
#!/bin/zsh
set -euo pipefail
export CBR_CLI_PATH="$CLI_BIN"
"$LAUNCH_SCRIPT" "$PROFILE_ID" >> "$LOG_PATH" 2>&1
EOF

chmod +x "$MACOS_DIR/RuntimeLauncher"
touch "$OUTPUT_APP_PATH"
