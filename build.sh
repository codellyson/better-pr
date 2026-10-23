#!/bin/bash
# Builds Weaver.app into ~/Applications and points ~/bin/ship at the bundled engine.
set -euo pipefail
cd "$(dirname "$0")"
swift build -c release
app=~/Applications/Weaver.app
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp .build/release/Ship "$app/Contents/MacOS/Weaver"
cp Resources/Info.plist "$app/Contents/Info.plist"
cp Resources/ship "$app/Contents/Resources/ship"
cp Resources/Ship.icns "$app/Contents/Resources/Weaver.icns"
chmod +x "$app/Contents/Resources/ship"
codesign --force --sign - "$app" >/dev/null 2>&1 || true
echo "$app"
