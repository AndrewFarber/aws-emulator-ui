#!/usr/bin/env bash
# Runs the launch test (src/desktop/test/smoke-launch.mjs) against the package
# package-desktop.sh left in src/desktop/out/ for this runner's architecture.
# It expects the app to say what to install when no Docker running Linux
# containers answers here, since no aws-emulator exists for macOS or Windows.
# build.yml and publish-app.yml run it after package-desktop.sh, in Git Bash
# on Windows.
# Usage: launch-test.sh <darwin|win32> [screenshots folder]
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "usage: launch-test.sh <darwin|win32> [screenshots folder]" >&2
  exit 2
fi
platform="$1"

# Git Bash's own paths (/d/a/…) mean nothing to Node on Windows.
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && (pwd -W 2>/dev/null || pwd) )"
screenshots="${2:-$root/.aws-emulator-ui/launch}"

# Node's, as package-desktop.sh picks it: Git Bash on Windows on Arm may run as x64.
arch="$(node -p process.arch)"

case "$platform" in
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
    echo "launch-test: $platform isn't darwin or win32" >&2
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
  node "$root/src/desktop/test/smoke-launch.mjs"
