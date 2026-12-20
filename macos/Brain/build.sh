#!/bin/sh
set -eu
cd "$(dirname "$0")"
dist="$(cd ../.. && pwd)/dist"
mkdir -p "$dist"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
stage="$work/image"
app="$stage/KOBO Brain.app"
res="$app/Contents/Resources"
mkdir -p "$app/Contents/MacOS" "$res/Web" "$work/KOBO.iconset"
cp Info.plist "$app/Contents/"
plutil -lint Info.plist
node bundle.mjs "$res/Web"
cp ../../LICENSE "$res/LICENSE.txt"
for size in 16 32 128; do
    cp "../../extension/icons/icon-$size.png" "$work/KOBO.iconset/icon_${size}x${size}.png"
done
cp ../../extension/icons/icon-32.png "$work/KOBO.iconset/icon_16x16@2x.png"
iconutil -c icns "$work/KOBO.iconset" -o "$res/KOBO.icns"
exe="$app/Contents/MacOS/KOBOBrain"
xcrun swiftc -target arm64-apple-macosx15.0 -O main.swift Store.swift Checks.swift IPC.swift Server.swift BrowserDiscovery.swift Pairing.swift Drive.swift -o "$exe"
xcrun swiftc -target arm64-apple-macosx15.0 -O Host.swift IPC.swift -o "$app/Contents/MacOS/KOBOHost"
codesign --force --sign - "$app/Contents/MacOS/KOBOHost"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
"$exe" --self-test "$@"
ln -s /Applications "$stage/Applications"
version=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" Info.plist)
dmg="KOBO-Brain-$version-arm64.dmg"
hdiutil create -quiet -volname "KOBO Brain Beta" -srcfolder "$stage" -fs HFS+ -format UDZO "$work/$dmg"
codesign --force --sign - "$work/$dmg"
hdiutil verify -quiet "$work/$dmg"
cp "$work/$dmg" "$dist/$dmg"
echo "$dist/$dmg"
