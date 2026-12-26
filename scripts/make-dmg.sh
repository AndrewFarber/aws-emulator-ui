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

cp -R "$app" "$staging/"
ln -s /Applications "$staging/Applications"
hdiutil create -volname "AWS Emulator UI" -srcfolder "$staging" -fs HFS+ -format UDZO -ov "$dmg"
