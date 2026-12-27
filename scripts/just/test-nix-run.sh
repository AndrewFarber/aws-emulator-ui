#!/usr/bin/env bash
# `just test-nix-run` (check.yml's test-nix-run job): the flake's package, as
# `nix run github:AndrewFarber/aws-emulator-ui` builds it. Evaluates the flake,
# fetches every npm dependency by its lockfile's integrity hash (importNpmLock),
# builds the package and the CDK CLI, then opens the package and checks it
# starts (src/desktop/test/smoke-launch.mjs). The recipe installs src/desktop's
# npm packages first, which the launch test needs.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

nix flake check --no-build
nix build --no-link --quiet .#aws-emulator-ui.npmDeps .#aws-emulator-ui.web.npmDeps .#aws-emulator-ui.engineDeps.npmDeps
nix build --no-link --quiet .#aws-cdk
nix build --quiet .#aws-emulator-ui -o .aws-emulator-ui/package
app="$(readlink -f .aws-emulator-ui/package)"
# The wrapper's settings: the engine and the built UI, from the Nix store.
eval "$(grep '^export EMU_UI_' "$app/bin/aws-emulator-ui")"
ELECTRON_PATH="$(readlink -f "$(command -v electron)")" SMOKE_APP_DIR="$app/share/aws-emulator-ui" \
  SMOKE_SCREENSHOTS="$PWD/.aws-emulator-ui/launch" \
  xvfb-run -a -s "-screen 0 1600x1200x24" node src/desktop/test/smoke-launch.mjs
