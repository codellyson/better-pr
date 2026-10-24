#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."

export CLANG_MODULE_CACHE_PATH="${CLANG_MODULE_CACHE_PATH:-/tmp/weaver-clang-cache}"
export SWIFT_MODULECACHE_PATH="${SWIFT_MODULECACHE_PATH:-/tmp/weaver-clang-cache}"
swift Resources/Icon/draw-icon.swift Resources/Icon/icon-1024.png

tempdir="$(mktemp -d)"
trap 'rm -rf "$tempdir"' EXIT
iconset="$tempdir/Weaver.iconset"
mkdir -p "$iconset"
for size in 16 32 128 256 512; do
    sips -z "$size" "$size" Resources/Icon/icon-1024.png --out "$iconset/icon_${size}x${size}.png" >/dev/null
    double=$((size * 2))
    sips -z "$double" "$double" Resources/Icon/icon-1024.png --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o Resources/Ship.icns
