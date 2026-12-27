#!/usr/bin/env bash
# Builds the desktop app's package for Linux, macOS or Windows, on that
# platform, without Nix, for this machine's architecture (x64 or arm64), into
# <out>. build-packages.yml builds each architecture's package on a runner of its own,
# then launches it (scripts/test-launch.sh), so the package it keeps is the one
# it launched.
#
#   linux   aws-emulator-ui_<amd64|arm64>.deb: Debian and Ubuntu (Forge's deb
#           maker, with deb/postinst and deb/postrm; needs dpkg-deb)
#   darwin  aws-emulator-ui_macos_<arch>.dmg: the app, signed ad hoc (Apple
#           silicon runs no unsigned code; this isn't a Developer ID, so macOS
#           still asks once whether to open it), beside a link to Applications
#   win32   aws-emulator-ui_windows_<arch>.exe: Squirrel's installer
#
# It fetches what Nix would pin, each by its SHA-256: the shipped catalog
# (fetch-catalog.mjs) and Electron's official zip (fetch-electron.mjs). It
# installs every npm package from the lockfiles without their scripts, builds
# the UI and the app, then packages with Electron Forge (forge.config.mjs). The
# packaged app also stays in src/desktop/out/ (macOS, Windows), which the launch
# test runs; on Linux it launches the installed .deb instead.
#
# Usage: package-desktop.sh <linux|darwin|win32> <out>
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: package-desktop.sh <linux|darwin|win32> <out>" >&2
  exit 2
fi
platform="$1"
out="$2"
case "$platform" in
  linux | darwin | win32) ;;
  *)
    echo "package-desktop: $platform isn't linux, darwin or win32" >&2
    exit 2
    ;;
esac

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Node's, not uname's: Git Bash on Windows on Arm may run as x64.
arch="$(node -p process.arch)"
case "$arch" in
  x64 | arm64) ;;
  *)
    echo "package-desktop: no package for $arch" >&2
    exit 2
    ;;
esac
echo "package-desktop: $platform $arch"

echo "package-desktop: the shipped catalog"
node "$root/scripts/fetch-catalog.mjs"

echo "package-desktop: npm packages, from the lockfiles, without their scripts"
for package in engine frontend desktop; do
  (cd "$root/src/$package" && ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --ignore-scripts --no-audit --no-fund)
done

echo "package-desktop: the UI, then the app with its engine"
(cd "$root/src/frontend" && npm run build)
(cd "$root/src/desktop" && npm run build)

echo "package-desktop: Electron's official zip"
node "$root/scripts/fetch-electron.mjs" "$platform" "$arch" "$work/electron"
export EMU_UI_ELECTRON_ZIP_DIR="$work/electron"

cd "$root/src/desktop"
rm -rf out

if [ "$platform" = linux ]; then
  ./node_modules/.bin/electron-forge make --platform linux --arch "$arch"
  # Debian's names for the architectures, as the release names its .debs.
  deb_arch=amd64
  if [ "$arch" = arm64 ]; then
    deb_arch=arm64
  fi
  debs=(out/make/deb/"$arch"/*.deb)
  if [ ${#debs[@]} -ne 1 ]; then
    echo "package-desktop: expected one .deb in out/make/deb/$arch, found ${#debs[@]}" >&2
    exit 1
  fi
  cp "${debs[0]}" "$out/aws-emulator-ui_$deb_arch.deb"
elif [ "$platform" = darwin ]; then
  # The .icns, from the app icon, with macOS's own tools.
  iconset="$work/app-icon.iconset"
  mkdir -p "$iconset"
  for size in 16 32 128 256 512; do
    sips -z "$size" "$size" assets/app-icon.png --out "$iconset/icon_${size}x${size}.png" >/dev/null
    double=$((size * 2))
    sips -z "$double" "$double" assets/app-icon.png --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
  done
  iconutil --convert icns "$iconset" --output "$work/app-icon.icns"
  export EMU_UI_APP_ICON="$work/app-icon.icns"

  ./node_modules/.bin/electron-forge package --platform darwin --arch "$arch"
  app="out/AWS Emulator UI-darwin-$arch/AWS Emulator UI.app"
  # Signing and the .dmg print nothing while they work, and take most of the
  # time on CI's Macs: these lines' timestamps say how long each one took.
  files="$(find "$app" -type f | wc -l | tr -d ' ')"
  echo "package-desktop: signing the app ad hoc ($files files)"
  codesign --force --deep --sign - "$app"
  echo "package-desktop: the .dmg"
  "$root/scripts/make-dmg.sh" "$app" "$out/aws-emulator-ui_macos_$arch.dmg"
else
  export EMU_UI_APP_ICON="$root/src/desktop/assets/app-icon.ico"
  # electron-winstaller's install script, which --ignore-scripts skipped: 7-Zip
  # for the machine building.
  winstaller="node_modules/electron-winstaller/vendor"
  cp "$winstaller/7z-$arch.exe" "$winstaller/7z.exe"
  cp "$winstaller/7z-$arch.dll" "$winstaller/7z.dll"

  ./node_modules/.bin/electron-forge make --platform win32 --arch "$arch"
  cp "out/make/squirrel.windows/$arch/aws-emulator-ui-setup.exe" "$out/aws-emulator-ui_windows_$arch.exe"
fi

echo "package-desktop: made"
ls -l "$out"
