#!/bin/zsh
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: launch-runtime.sh <PROFILE_ID> [extra cbr args...]" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BINARY="${CBR_CLI_PATH:-$REPO_ROOT/dist/cbr}"

if [[ ! -x "$BINARY" ]]; then
  echo "Missing runtime binary at $BINARY. Run 'bun run build' first." >&2
  exit 1
fi

PROFILE_ID="$1"
shift
"$BINARY" runtime start "$PROFILE_ID" "$@"

