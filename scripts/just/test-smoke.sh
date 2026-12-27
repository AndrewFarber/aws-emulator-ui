#!/usr/bin/env bash
# `just test-smoke [port]` (check.yml's test-smoke job): drives the app built
# from source end to end under a virtual display (src/desktop/test/smoke.mjs):
# starts an instance on port, drives every custom console, the catalog, the
# generic consoles and Deploy, quits, then starts one on port+1 and kills
# Electron. A temporary HOME keeps it off ~/.aws/emulator. The recipe builds
# the app and runs the engine's real-Docker test first. With SMOKE_CONTAINER=1
# it also starts a container instance.
# Usage: test-smoke.sh <port>
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

EMU_UI_RENDERER_DIR="$PWD/src/desktop/renderer" \
  ELECTRON_PATH="$(readlink -f "$(command -v electron)")" SMOKE_PORT="$1" \
  SMOKE_SCREENSHOTS="$PWD/.aws-emulator-ui/smoke" \
  xvfb-run -a -s "-screen 0 1600x1200x24" node src/desktop/test/smoke.mjs
