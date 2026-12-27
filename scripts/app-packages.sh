#!/usr/bin/env bash
# Checks a folder holds the app's six packages, each built on its own runner
# by scripts/package-desktop.sh, and prints their SHA-256s as SHA256SUMS
# lists them. It refuses a folder missing one, or holding any other
# aws-emulator-ui_* file, since a release uploads every one. build.yml's
# record job runs it before it attests them, publish-app.yml before it
# publishes them. `just test-ci` tests it (app-packages.test.sh).
# Usage: app-packages.sh <folder>
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: app-packages.sh <folder>" >&2
  exit 2
fi
folder="$1"

packages=(
  aws-emulator-ui_amd64.deb
  aws-emulator-ui_arm64.deb
  aws-emulator-ui_macos_arm64.dmg
  aws-emulator-ui_macos_x64.dmg
  aws-emulator-ui_windows_x64.exe
  aws-emulator-ui_windows_arm64.exe
)

# Whether the name is one of the packages.
is_package() {
  local package
  for package in "${packages[@]}"; do
    if [ "$package" = "$1" ]; then
      return 0
    fi
  done
  return 1
}

for name in "${packages[@]}"; do
  if [ ! -f "$folder/$name" ]; then
    echo "no $name in $folder" >&2
    exit 1
  fi
done

shopt -s nullglob
for path in "$folder"/aws-emulator-ui_*; do
  name="$(basename "$path")"
  if ! is_package "$name"; then
    echo "$name in $folder isn't one of the packages" >&2
    exit 1
  fi
done

cd "$folder"
sha256sum "${packages[@]}"
