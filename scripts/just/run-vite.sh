#!/usr/bin/env bash
# `just run-vite`: the desktop app on Vite's dev server, with hot reload for
# the UI. The recipe installs the npm packages and links the catalog first.
# Restart it after changing src/desktop or the engine.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

(cd src/desktop && npm run build)
(cd src/frontend && npx vite) &
trap 'kill $!' EXIT
EMU_UI_DEV_URL=http://localhost:5173 electron src/desktop
