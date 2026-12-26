#!/usr/bin/env bash
# Builds the desktop app's package for macOS or Windows, on that platform,
# without Nix, for this machine's architecture (x64 or arm64), into <out>.
# Each architecture's package is built on its own runner, so the package the
# launch test runs is the one published.
#
#   darwin  aws-emulator-ui_macos_<arch>.dmg: the app, signed ad hoc (Apple
#           silicon runs no unsigned code; this isn't a Developer ID, so macOS
#           still asks once whether to open it), beside a link to Applications
#   win32   aws-emulator-ui_windows_<arch>.exe: Squirrel's installer
#
# It fetches what Nix would pin, each by its SHA-256: the shipped catalog
# (fetch-catalog.mjs) and Electron's official zip (fetch-electron.mjs). It
# installs every npm package from the lockfiles without their scripts, builds
# the UI and the app, then packages with Electron Forge (forge.config.mjs). The
# packaged app stays in src/desktop/out/ for the launch test
# (src/desktop/test/smoke-launch.mjs).
#
# With --app-only, it makes no .dmg or installer: the app in src/desktop/out/
# alone, which is all the launch test runs. build.yml runs it so on every
# change to the app; publish-app.yml makes the packages for each release.
#
# Usage: package-desktop.sh <darwin|win32> <out>
#        package-desktop.sh --app-only <darwin|win32>
set -euo pipefail

app_only=false
if [ $# -eq 2 ] && [ "$1" = --app-only ]; then
  app_only=true
  platform="$2"
elif [ $# -eq 2 ]; then
  platform="$1"
  out="$2"
else
  echo "usage: package-desktop.sh <darwin|win32> <out> | --app-only <darwin|win32>" >&2
  exit 2
fi
case "$platform" in
  darwin | win32) ;;
  *)
    echo "package-desktop: $platform isn't darwin or win32" >&2
    exit 2
    ;;
esac

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ "$app_only" = false ]; then
  mkdir -p "$out"
  out="$(cd "$out" && pwd)"
fi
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

if [ "$platform" = darwin ]; then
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
  codesign --force --deep --sign - "$app"
  if [ "$app_only" = false ]; then
    "$root/scripts/make-dmg.sh" "$app" "$out/aws-emulator-ui_macos_$arch.dmg"
  fi
elif [ "$app_only" = true ]; then
  export EMU_UI_APP_ICON="$root/src/desktop/assets/app-icon.ico"
  ./node_modules/.bin/electron-forge package --platform win32 --arch "$arch"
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
if [ "$app_only" = true ]; then
  ls -d out/*/
else
  ls -l "$out"
fi
