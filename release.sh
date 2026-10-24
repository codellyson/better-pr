#!/bin/bash
# Build and verify a versioned macOS app archive in dist/.
set -euo pipefail
cd "$(dirname "$0")"

version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' Resources/Info.plist)
build=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' Resources/Info.plist)
arch=$(uname -m)
archive_name="Weaver-${version}-${arch}.zip"
dist="$PWD/dist"
mkdir -p "$dist"
stage=$(mktemp -d "$dist/.stage.XXXXXX")
trap 'rm -rf "$stage"' EXIT
app="$stage/Weaver.app"

export CLANG_MODULE_CACHE_PATH="${TMPDIR:-/tmp}/weaver-clang-cache"
export SWIFT_MODULECACHE_PATH="$CLANG_MODULE_CACHE_PATH"
mkdir -p "$CLANG_MODULE_CACHE_PATH"

swift test --disable-sandbox
swift build -c release --disable-sandbox

mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp .build/release/Ship "$app/Contents/MacOS/Weaver"
cp Resources/Info.plist "$app/Contents/Info.plist"
cp Resources/ship "$app/Contents/Resources/ship"
cp Resources/Ship.icns "$app/Contents/Resources/Weaver.icns"
chmod 755 "$app/Contents/MacOS/Weaver" "$app/Contents/Resources/ship"

if [[ -n ${WEAVER_SIGN_IDENTITY:-} ]]; then
  codesign --force --options runtime --timestamp --sign "$WEAVER_SIGN_IDENTITY" "$app"
else
  codesign --force --sign - "$app"
fi

plutil -lint "$app/Contents/Info.plist"
codesign --verify --deep --strict --verbose=2 "$app"
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")" = Weaver
test -x "$app/Contents/MacOS/Weaver"
test -x "$app/Contents/Resources/ship"
test -s "$app/Contents/Resources/Weaver.icns"

ditto -c -k --sequesterRsrc --keepParent "$app" "$stage/$archive_name"
if [[ -n ${WEAVER_NOTARY_PROFILE:-} ]]; then
  if [[ -z ${WEAVER_SIGN_IDENTITY:-} ]]; then
    echo 'WEAVER_NOTARY_PROFILE requires WEAVER_SIGN_IDENTITY.' >&2
    exit 1
  fi
  xcrun notarytool submit "$stage/$archive_name" --keychain-profile "$WEAVER_NOTARY_PROFILE" --wait
  xcrun stapler staple "$app"
  xcrun stapler validate "$app"
  ditto -c -k --sequesterRsrc --keepParent "$app" "$stage/$archive_name"
fi

mv -f "$stage/$archive_name" "$dist/$archive_name"
(cd "$dist" && shasum -a 256 "$archive_name" > "$archive_name.sha256")
echo "Weaver $version ($build) [$arch]: $dist/$archive_name"
if [[ -z ${WEAVER_SIGN_IDENTITY:-} ]]; then
  echo 'Local candidate only: ad hoc signed; Developer ID signing and notarization are required for distribution.'
elif [[ -z ${WEAVER_NOTARY_PROFILE:-} ]]; then
  echo 'Developer ID signed, but not notarized.'
fi
