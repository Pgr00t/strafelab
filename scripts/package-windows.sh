#!/usr/bin/env bash
# Builds release/Strafelab-windows.zip. It runs on any system, because Electron's Windows build is only downloaded and filled in.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build:desktop
version=$(node -p "require('electron/package.json').version")
base="https://github.com/electron/electron/releases/download/v$version"
name="electron-v$version-win32-x64.zip"
mkdir -p release/cache
[ -f "release/cache/$name" ] || curl -fL -o "release/cache/$name" "$base/$name"
(cd release/cache && curl -fsL "$base/SHASUMS256.txt" | grep " \*$name\$" | sha256sum -c -)
out=release/Strafelab
rm -rf "$out" release/Strafelab-windows.zip
mkdir -p "$out"
unzip -q "release/cache/$name" -d "$out"
mv "$out/electron.exe" "$out/Strafelab.exe"
rm "$out/resources/default_app.asar"
find "$out/locales" -type f ! -name en-US.pak -delete
app="$out/resources/app"
mkdir -p "$app"
cp -r dist dist-desktop "$app/"
# The map images are not ours to pass on. The program downloads them itself.
rm -rf "$app/dist/maps"
cp LICENSE "$app/"
node -e "const {name,version,main}=require('./package.json');console.log(JSON.stringify({name,productName:'Strafelab',version,main}))" > "$app/package.json"
(cd release && zip -qr -6 Strafelab-windows.zip Strafelab)
ls -lh release/Strafelab-windows.zip
