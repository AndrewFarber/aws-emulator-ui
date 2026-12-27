#!/usr/bin/env bash
# Runs the launch test (src/desktop/test/smoke-launch.mjs) against the package
# package-desktop.sh built for this machine's architecture: on Linux the
# installed .deb (/usr/lib/aws-emulator-ui, under a virtual display), on macOS
# and Windows the app it left in src/desktop/out/. The app opens, draws the UI
# and the engine answers; when no Docker running Linux containers answers
# here, it must say what to install, since no aws-emulator is on its PATH.
# build-packages.yml runs it after package-desktop.sh (in Git Bash on Windows); it
# needs src/desktop's npm packages, which package-desktop.sh installs.
# Usage: test-launch.sh <linux|darwin|win32> [screenshots folder]
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "usage: test-launch.sh <linux|darwin|win32> [screenshots folder]" >&2
  exit 2
fi
platform="$1"

# Git Bash's own paths (/d/a/…) mean nothing to Node on Windows.
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && (pwd -W 2>/dev/null || pwd) )"
screenshots="${2:-$root/.aws-emulator-ui/launch}"

# Node's, as package-desktop.sh picks it: Git Bash on Windows on Arm may run as x64.
arch="$(node -p process.arch)"

# On Linux, the test runs under a virtual display.
display=()
case "$platform" in
  linux)
    app=/usr/lib/aws-emulator-ui
    if [ ! -x "$app/aws-emulator-ui" ]; then
      echo "test-launch: no $app/aws-emulator-ui; install the .deb first" >&2
      exit 1
    fi
    executable="$app/aws-emulator-ui"
    resources="$app/resources/app"
    display=(xvfb-run -a -s "-screen 0 1600x1200x24")
    ;;
  darwin)
    app="$root/src/desktop/out/AWS Emulator UI-darwin-$arch/AWS Emulator UI.app"
    executable="$app/Contents/MacOS/aws-emulator-ui"
    resources="$app/Contents/Resources/app"
    ;;
  win32)
    app="$root/src/desktop/out/aws-emulator-ui-win32-$arch"
    executable="$app/aws-emulator-ui.exe"
    resources="$app/resources/app"
    ;;
  *)
    echo "test-launch: $platform isn't linux, darwin or win32" >&2
    exit 2
    ;;
esac

# Without a Docker that answers and runs Linux containers (the engine's own
# check), nothing here can start an instance. windows-latest's Docker answers,
# but runs Windows containers.
expect_cannot_start=1
if [ "$(docker info --format '{{.OSType}}' 2>/dev/null || true)" = linux ]; then
  expect_cannot_start=0
fi

ELECTRON_PATH="$executable" SMOKE_APP_DIR="$resources" \
  SMOKE_EXPECT_CANNOT_START="$expect_cannot_start" SMOKE_SCREENSHOTS="$screenshots" \
  ${display[@]+"${display[@]}"} node "$root/src/desktop/test/smoke-launch.mjs"
