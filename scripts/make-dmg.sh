#!/usr/bin/env bash
# Makes a .dmg of a macOS app, with macOS's own hdiutil: the app beside a link
# to /Applications, so people drag one onto the other. package-desktop.sh runs
# it on macOS. Usage: make-dmg.sh <app> <dmg>
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: make-dmg.sh <app> <dmg>" >&2
  exit 2
fi
app="$1"
dmg="$2"

staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT

echo "make-dmg: copying the app into a staging folder"
cp -R "$app" "$staging/"
ln -s /Applications "$staging/Applications"

# hdiutil sometimes fails at once with "Resource busy" on CI's Macs; a second
# try a little later works.
for attempt in 1 2 3; do
  echo "make-dmg: hdiutil create (try $attempt of 3)"
  if hdiutil create -volname "AWS Emulator UI" -srcfolder "$staging" -fs HFS+ -format UDZO -ov "$dmg"; then
    exit 0
  fi
  echo "make-dmg: hdiutil failed (try $attempt of 3)" >&2
  sleep 10
done
exit 1
