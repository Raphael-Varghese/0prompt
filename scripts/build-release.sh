#!/usr/bin/env bash
# Builds release assets into ./release:
#   0prompt-<ver>.tgz                 npm package
#   0prompt-<ver>-installer.zip       npm package + install.sh + install.bat + docs
#   0prompt-<ver>-win-x64.zip         Windows portable build with 0prompt.exe + node.exe
#   SHA256SUMS-<ver>.txt              checksums
#   notes.md                          release notes from CHANGELOG.md
# To include the Windows build, set ZIG (zig compiler) and NODE_WIN_ZIP (official node win-x64 zip).
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./package.json').version")
ZIG_BIN="${ZIG:-zig}"
OUT=release

rm -rf "$OUT"
mkdir -p "$OUT/installer" "$OUT/win"
echo "Building 0prompt $VERSION"

npm run build
npm pack --pack-destination "$OUT" >/dev/null
TGZ="$OUT/0prompt-$VERSION.tgz"

cp "$TGZ" install.sh install.bat LICENSE README.md CHANGELOG.md "$OUT/installer/"
chmod +x "$OUT/installer/install.sh"
(cd "$OUT/installer" && zip -q -r "../0prompt-$VERSION-installer.zip" .)

if [ -n "${NODE_WIN_ZIP:-}" ] && command -v "$ZIG_BIN" >/dev/null 2>&1; then
  STAGE="$OUT/win/0prompt-win-x64"
  mkdir -p "$STAGE"
  "$ZIG_BIN" cc -target x86_64-windows-gnu -O2 -static -o "$STAGE/0prompt.exe" packaging/launcher.c -lshell32
  unzip -q -j "$NODE_WIN_ZIP" '*/node.exe' -d "$STAGE"
  cp package.json package-lock.json LICENSE README.md CHANGELOG.md install.bat "$STAGE/"
  cp -r dist docs examples "$STAGE/"
  (cd "$STAGE" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null)
  (cd "$OUT/win" && zip -q -r "../0prompt-$VERSION-win-x64.zip" 0prompt-win-x64)
else
  echo "Skipping Windows zip (set ZIG and NODE_WIN_ZIP to include 0prompt.exe)."
fi

node scripts/notes.mjs "$VERSION" > "$OUT/notes.md"
(cd "$OUT" && sha256sum *.tgz *.zip > "SHA256SUMS-$VERSION.txt")
echo
ls -lh "$OUT"/*.tgz "$OUT"/*.zip "$OUT"/SHA256SUMS-*.txt "$OUT/notes.md"
