#!/usr/bin/env sh
# Installs 0prompt on Linux, macOS and other POSIX systems.
# Usage: ./install.sh [--prefix DIR]
# Uses a 0prompt-*.tgz in this folder when present, then this folder, then the npm registry.
set -eu

DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PREFIX=""
while [ $# -gt 0 ]; do
  case "$1" in
    --prefix) [ $# -ge 2 ] || { echo "--prefix needs a folder" >&2; exit 2; }; PREFIX="$2"; shift 2 ;;
    --prefix=*) PREFIX="${1#*=}"; shift ;;
    -h|--help) sed -n '2,5p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22.13 or newer is required. Get it from https://nodejs.org" >&2
  exit 1
fi
NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
NODE_MINOR=$(node -p "process.versions.node.split('.')[1]")
if [ "$NODE_MAJOR" -lt 22 ] || { [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -lt 13 ]; }; then
  echo "Node.js 22.13 or newer is required (found $(node -v)). Get it from https://nodejs.org" >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "npm was not found. Install Node.js from https://nodejs.org (it includes npm)." >&2
  exit 1
fi

TGZ=$(ls "$DIR"/0prompt-*.tgz 2>/dev/null | head -n 1 || true)
if [ -n "$TGZ" ]; then PKG="$TGZ"
elif [ -f "$DIR/package.json" ]; then PKG="$DIR"
else PKG="0prompt"; fi

echo "Installing 0prompt from: $PKG"
if [ -n "$PREFIX" ]; then
  npm install -g --prefix "$PREFIX" "$PKG"
  BIN="$PREFIX/bin"
else
  npm install -g "$PKG"
  BIN="$(npm prefix -g)/bin"
fi

# Environment: data folder (overridable with ZEROPROMPT_HOME) and PATH hint.
DATA_DIR="${ZEROPROMPT_HOME:-$HOME/.0prompt}"
mkdir -p "$DATA_DIR"
echo "Data folder: $DATA_DIR"

BIN_EXISTS=0
command -v 0prompt >/dev/null 2>&1 && BIN_EXISTS=1
[ -x "$BIN/0prompt" ] && BIN_EXISTS=1
if [ "$BIN_EXISTS" -eq 0 ]; then
  echo "0prompt is not on your PATH. Add this line to your shell profile:"
  echo "  export PATH=\"$BIN:\$PATH\""
fi

echo "Checking the install:"
if command -v 0prompt >/dev/null 2>&1; then 0prompt doctor || true; else "$BIN/0prompt" doctor || true; fi
cat <<'EOF'

Done. Next steps:
  0prompt target add staging --url <URL> --model <MODEL> --authorized "who allowed this test"
  0prompt plan staging        # preview, nothing is sent
  0prompt benchmark staging   # run the fixed test set

Optional environment variables:
  ZEROPROMPT_HOME       data folder (default ~/.0prompt)
  ZEROPROMPT_MAX_TESTS  default test limit
  ZEROPROMPT_STORAGE    local or a database profile name
API keys: run "0prompt secret set MY_KEY" or export MY_KEY=...
EOF
