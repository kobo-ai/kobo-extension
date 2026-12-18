#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
app="$work/KOBO Capture.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$work/KOBO.iconset"
for size in 16 32 128; do
    cp "extension/icons/icon-$size.png" "$work/KOBO.iconset/icon_${size}x${size}.png"
done
cp extension/icons/icon-32.png "$work/KOBO.iconset/icon_16x16@2x.png"
iconutil -c icns "$work/KOBO.iconset" -o "$app/Contents/Resources/KOBO.icns"
plutil -lint macos/Info.plist
cp macos/Info.plist "$app/Contents/Info.plist"
xcrun swiftc -O macos/KOBOCapture.swift -o "$app/Contents/MacOS/KOBOCapture"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
"$app/Contents/MacOS/KOBOCapture" --self-test
ditto -c -k --keepParent "$app" dist/kobo-capture-mac.zip
# Cloud-synced Desktop folders can attach Finder metadata that invalidates a bundle.
# Ship the archive and verify the actual artifact outside the synchronized folder.
ditto -x -k dist/kobo-capture-mac.zip "$work/check"
codesign --verify --strict "$work/check/KOBO Capture.app"
echo "Unzip dist/kobo-capture-mac.zip in a local folder to try KOBO Capture."
