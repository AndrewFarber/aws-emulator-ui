#!/usr/bin/env bash
# `just test-launch`: the launch test (src/desktop/test/smoke-launch.mjs) on the
# app built from source, as macOS and Windows see it: no aws-emulator on the
# app's PATH and no Docker answering, so it must say what to install. The
# recipe builds the app first. (scripts/test-launch.sh is build-packages.yml's: the same
# test on a package.)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

# This PATH without the folders holding an aws-emulator.
app_path="$(tr ':' '\n' <<<"$PATH" | while read -r dir; do [ -x "$dir/aws-emulator" ] || echo "$dir"; done | paste -sd:)"
SMOKE_APP_PATH="$app_path" DOCKER_HOST=unix:///nonexistent/docker.sock SMOKE_EXPECT_CANNOT_START=1 \
  EMU_UI_RENDERER_DIR="$PWD/src/desktop/renderer" ELECTRON_PATH="$(readlink -f "$(command -v electron)")" \
  SMOKE_SCREENSHOTS="$PWD/.aws-emulator-ui/launch" \
  xvfb-run -a -s "-screen 0 1600x1200x24" node src/desktop/test/smoke-launch.mjs
