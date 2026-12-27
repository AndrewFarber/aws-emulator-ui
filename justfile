# Development tasks. Every tool comes from the Nix dev shell (direnv loads it).
# Run `just` to list recipes.

set shell := ["bash", "-euo", "pipefail", "-c"]

# Recipe arguments reach the shell as "$1", "$@" (quoted), never pasted into the
# command line, so an argument can't inject shell code or be split on spaces.
set positional-arguments

# Tracked and new (not ignored) files matching a pattern, NUL-separated.
files := "git ls-files -z --cached --others --exclude-standard"
frontend := "src/frontend"
desktop := "src/desktop"
engine_pkg := "src/engine"
# TypeScript outside src/engine that runs against the engine, checked with it
# (its tsconfig includes them too): the e2e driver and the custom-console skill's scripts.
engine_extra := "../../test/e2e ../../.claude/skills/custom-console/scripts"
python_example := "examples/python-cdk"
config := justfile_directory() / ".config"
# Relative on purpose: Biome 2.6 skips the css.parser settings given an absolute path.
biome_config := "--config-path ../../.config/biome.json"
ruff := "ruff --config " + config / "ruff.toml"

# List recipes
default:
    @just --list

# Format everything
[group('all')]
fmt: fmt-engine fmt-web fmt-desktop fmt-nix fmt-python fmt-shell fmt-toml fmt-just

# Check formatting without changing files
[group('all')]
fmt-check: fmt-check-engine fmt-check-web fmt-check-desktop fmt-check-nix fmt-check-python fmt-check-shell fmt-check-toml fmt-check-just

# Lint everything
[group('all')]
lint: lint-engine lint-web lint-desktop lint-nix lint-python lint-shell lint-workflows lint-spelling lint-npm-pins

# Run unit tests
[group('all')]
test: test-engine test-web test-desktop test-ci

# Fast checks for every change: formatting, lints, unit tests
[group('all')]
verify: fmt-check lint test

# Everything CI should run: verify, plus flake evaluation and the npm dependency hashes
[group('all')]
check: verify nix-check npm-deps-check

# --- Engine (src/engine) -----------------------------------------------

# Install node_modules from the lockfile when it changed
[group('engine')]
engine-deps:
    cd {{ engine_pkg }} && if [[ ! node_modules/.package-lock.json -nt package-lock.json ]]; then npm ci --ignore-scripts --no-audit --no-fund; fi

# Format the engine, the e2e driver and the skill's scripts with Biome
[group('engine')]
fmt-engine:
    cd {{ engine_pkg }} && biome check {{ biome_config }} --linter-enabled=false --write . {{ engine_extra }}

# Check the engine's, the e2e driver's and the skill's scripts' formatting
[group('engine')]
fmt-check-engine:
    cd {{ engine_pkg }} && biome check {{ biome_config }} --linter-enabled=false . {{ engine_extra }}

# Biome lint, then type-check
[group('engine')]
lint-engine: engine-deps
    cd {{ engine_pkg }} && biome lint {{ biome_config }} . {{ engine_extra }} && npx tsc --noEmit -p .

# Link the shipped catalog's files at src/engine/catalogs: the ones
# src/engine/shipped-catalog.json names, fetched from its GitHub release by
# their hashes (nix/catalog.nix). Nothing to do when the link is there already:
# a published catalog never changes.
[doc("Link the shipped catalog's files at src/engine/catalogs (needs network once)")]
[group('engine')]
fetch-catalog:
    #!/usr/bin/env bash
    set -euo pipefail
    release="$(jq -r .release {{ engine_pkg }}/shipped-catalog.json)"
    if [ -L {{ engine_pkg }}/catalogs ] && [ -f "{{ engine_pkg }}/catalogs/$release/catalog.json" ]; then
      exit 0
    fi
    nix build --no-warn-dirty .#catalog --out-link {{ engine_pkg }}/catalogs

# Move to another AWS Emulator release (the newest LTS one, or the one given):
# checks AWS's signature on its packages, writes src/engine/container/release.json
# and ships its published catalog (see scripts/emulator-release.sh; needs gh).
# Open a pull request with both; reload the dev shell for its aws-emulator.
[doc("Move to the newest (or given) AWS Emulator release, with its catalog (needs gh)")]
[group('engine')]
emulator-release *release:
    scripts/emulator-release.sh "$@"
    just fetch-catalog

# Point the app at the published catalog of the release
# src/engine/container/release.json names, after checking its attestation:
# rewrites src/engine/shipped-catalog.json (see scripts/ship-catalog.sh; needs
# gh). `just emulator-release` runs it.
[doc("Ship the published catalog of the pinned AWS Emulator release (needs gh)")]
[group('engine')]
ship-catalog:
    scripts/ship-catalog.sh
    just fetch-catalog

# Extract the pinned AWS Emulator release's catalog (or the given one's) from
# its own source into .aws-emulator-ui/extracted, to try an extractor change
# (needs network; see scripts/catalog.sh). Only publish-catalog.yml publishes
# catalogs.
[doc("Extract the pinned AWS Emulator release's catalog, to try the extractor")]
[group('engine')]
catalog *release:
    scripts/catalog.sh .aws-emulator-ui/extracted "$@"

# Engine tests (node:test, plain Node); pass extra flags, e.g. `just test-engine --test-name-pattern strip`
[group('engine')]
test-engine *args: engine-deps fetch-catalog
    cd {{ engine_pkg }} && node --test --test-reporter=spec --test-concurrency=1 "$@" "test/**/*.test.ts"

# --- Web UI (src/frontend) ------------------------------------------------

# Install node_modules from the lockfile when it changed, and link the UI SDK
# skill it ships into .claude/skills (for Claude Code; gitignored)
[doc("Install the UI's node_modules when the lockfile changed; link the UI SDK skill")]
[group('web')]
web-deps:
    cd {{ frontend }} && if [[ ! node_modules/.package-lock.json -nt package-lock.json ]]; then npm ci --ignore-scripts --no-audit --no-fund; fi
    mkdir -p .claude/skills && ln -sfn ../../{{ frontend }}/node_modules/@ui-sdk/core/skills/ui-sdk .claude/skills/ui-sdk

# Format the web UI with Biome
[group('web')]
fmt-web:
    cd {{ frontend }} && biome check {{ biome_config }} --linter-enabled=false --write .

# Check the web UI's formatting
[group('web')]
fmt-check-web:
    cd {{ frontend }} && biome check {{ biome_config }} --linter-enabled=false .

# Biome lint, then type-check
[group('web')]
lint-web: web-deps
    cd {{ frontend }} && biome lint {{ biome_config }} . && npx tsc -b

# The UI's unit tests (node:test, plain Node): its plain functions, no React
[group('web')]
test-web *args: web-deps
    cd {{ frontend }} && node --test --test-reporter=spec "$@" "test/**/*.test.ts"

# Add shadcn components (pinned CLI, this project's components.json), e.g. `just ui-add tabs`
[group('web')]
ui-add +components: web-deps
    cd {{ frontend }} && npx shadcn add "$@"

# --- Desktop app (src/desktop) -------------------------------------------

# Install node_modules from the lockfile when it changed. Electron itself comes
# from the dev shell, so skip npm's binary download
[doc("Install the desktop app's node_modules when the lockfile changed")]
[group('desktop')]
desktop-deps:
    cd {{ desktop }} && if [[ ! node_modules/.package-lock.json -nt package-lock.json ]]; then ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --ignore-scripts --no-audit --no-fund; fi

# Format the desktop app with Biome
[group('desktop')]
fmt-desktop:
    cd {{ desktop }} && biome check {{ biome_config }} --linter-enabled=false --write .

# Check the desktop app's formatting
[group('desktop')]
fmt-check-desktop:
    cd {{ desktop }} && biome check {{ biome_config }} --linter-enabled=false .

# Biome lint, then type-check (the desktop app imports the UI's protocol types)
[group('desktop')]
lint-desktop: desktop-deps
    cd {{ desktop }} && biome lint {{ biome_config }} . && npx tsc --noEmit -p .

# The main process's security checks (src/guards.ts), under plain Node: no Electron
[group('desktop')]
test-desktop *args: desktop-deps
    cd {{ desktop }} && node --test --test-reporter=spec "$@" "test/**/*.test.ts"

# Build the desktop app: the UI (into src/desktop/renderer), then the main
# process with the engine, the preload, the watchdog, the deploy worker, the
# catalogs and the CDK toolkit (into src/desktop/dist)
[doc("Build the desktop app: the UI, then the main process with the engine")]
[group('desktop')]
build-desktop: web-deps desktop-deps engine-deps fetch-catalog
    cd {{ frontend }} && npm run build
    cd {{ desktop }} && npm run build

# Build and run the desktop app. It uses your real ~/.aws/emulator, so start
# instances on a spare port, not 9297
[doc("Build and run the desktop app (real ~/.aws/emulator; use a spare port)")]
[group('desktop')]
desktop: build-desktop
    electron {{ desktop }}

# Run the desktop app on Vite's dev server, with hot reload for the UI. Restart it
# after changing src/desktop or the engine
[doc("Run the desktop app on Vite's dev server, with hot reload for the UI")]
[group('desktop')]
dev-desktop: web-deps desktop-deps engine-deps fetch-catalog
    #!/usr/bin/env bash
    set -euo pipefail
    (cd {{ desktop }} && npm run build)
    (cd {{ frontend }} && npx vite) &
    trap 'kill $!' EXIT
    EMU_UI_DEV_URL=http://localhost:5173 electron {{ desktop }}

# Drive the built app end to end under a virtual display (src/desktop/test/smoke.mjs):
# start an instance on port, drive every custom console, the catalog, the generic
# consoles and Deploy, quit, then start one on port+1 and kill Electron. A temporary
# HOME keeps it off ~/.aws/emulator
[doc("Drive the built app end to end under a virtual display")]
[group('desktop')]
smoke-desktop port="9481": build-desktop
    EMU_UI_RENDERER_DIR="{{ justfile_directory() }}/{{ desktop }}/renderer" \
      ELECTRON_PATH="$(readlink -f "$(command -v electron)")" SMOKE_PORT="$1" \
      SMOKE_SCREENSHOTS="{{ justfile_directory() }}/.aws-emulator-ui/smoke" \
      xvfb-run -a -s "-screen 0 1600x1200x24" node {{ desktop }}/test/smoke.mjs

# The launch test (test/smoke-launch.mjs) as macOS and Windows see the app: no
# aws-emulator on the app's PATH and no Docker answering, so it says what to install
[group('desktop')]
smoke-launch: build-desktop
    #!/usr/bin/env bash
    set -euo pipefail
    app_path="$(tr ':' '\n' <<<"$PATH" | while read -r dir; do [ -x "$dir/aws-emulator" ] || echo "$dir"; done | paste -sd:)"
    SMOKE_APP_PATH="$app_path" DOCKER_HOST=unix:///nonexistent/docker.sock SMOKE_EXPECT_CANNOT_START=1 \
      EMU_UI_RENDERER_DIR="$PWD/{{ desktop }}/renderer" ELECTRON_PATH="$(readlink -f "$(command -v electron)")" \
      SMOKE_SCREENSHOTS="$PWD/.aws-emulator-ui/smoke" \
      xvfb-run -a -s "-screen 0 1600x1200x24" node {{ desktop }}/test/smoke-launch.mjs

# The same smoke test against the Nix package (.#aws-emulator-ui), as CI runs it
[group('desktop')]
smoke-desktop-package port="9481": desktop-deps
    #!/usr/bin/env bash
    set -euo pipefail
    nix build .#aws-emulator-ui -o .aws-emulator-ui/package
    app="$(readlink -f .aws-emulator-ui/package)"
    # The wrapper's settings: the engine and the built UI, from the Nix store.
    eval "$(grep '^export EMU_UI_' "$app/bin/aws-emulator-ui")"
    ELECTRON_PATH="$(readlink -f "$(command -v electron)")" SMOKE_APP_DIR="$app/share/aws-emulator-ui" \
      SMOKE_PORT="$1" SMOKE_SCREENSHOTS="$PWD/.aws-emulator-ui/smoke" \
      xvfb-run -a -s "-screen 0 1600x1200x24" node {{ desktop }}/test/smoke.mjs

# The .debs (amd64, arm64), for Debian and Ubuntu without Nix, into .aws-emulator-ui/deb
[group('desktop')]
build-deb:
    nix build .#aws-emulator-ui-deb -o .aws-emulator-ui/deb

# The same smoke test against the installed .deb (`sudo apt install ./aws-emulator-ui_*_amd64.deb`
# first), as CI runs it. Not on NixOS: the .deb's Electron needs the system's libraries
[group('desktop')]
smoke-desktop-deb port="9481": desktop-deps
    #!/usr/bin/env bash
    set -euo pipefail
    app=/usr/lib/aws-emulator-ui
    ELECTRON_PATH="$app/aws-emulator-ui" SMOKE_APP_DIR="$app/resources/app" \
      EMU_UI_RENDERER_DIR="$app/resources/app/renderer" \
      SMOKE_PORT="$1" SMOKE_SCREENSHOTS="$PWD/.aws-emulator-ui/smoke" \
      xvfb-run -a -s "-screen 0 1600x1200x24" node {{ desktop }}/test/smoke.mjs

# --- Nix ------------------------------------------------------------------

# Format Nix files with nixfmt
[group('nix')]
fmt-nix:
    {{ files }} '*.nix' | xargs -0 -r nixfmt

# Check Nix files' formatting
[group('nix')]
fmt-check-nix:
    {{ files }} '*.nix' | xargs -0 -r nixfmt --check

# Lint Nix files: statix for anti-patterns, deadnix for unused code
[group('nix')]
lint-nix:
    {{ files }} '*.nix' | xargs -0 -r -n1 statix check
    {{ files }} '*.nix' | xargs -0 -r deadnix --fail

# Evaluate the flake (packages, dev shell)
[group('nix')]
nix-check:
    nix flake check --no-build

# Fetch the npm dependencies of the UI, the engine and the desktop app as Nix does
# (importNpmLock), each checked against its lockfile's integrity hash, so a broken
# lockfile fails here, without building the app
[doc("Fetch every npm dependency as Nix does, checked against its lockfile")]
[group('nix')]
npm-deps-check:
    nix build --no-link --quiet .#aws-emulator-ui.npmDeps .#aws-emulator-ui.web.npmDeps .#aws-emulator-ui.engineDeps.npmDeps

# Build the packages (aws-emulator-ui, aws-emulator-ui-deb, aws-cdk)
[group('nix')]
build:
    nix build .#aws-emulator-ui .#aws-emulator-ui-deb .#aws-cdk

# --- Python ---------------------------------------------------------------

# Format Python with ruff, and sort its imports
[group('python')]
fmt-python:
    {{ ruff }} format
    {{ ruff }} check --select I --fix

# Check Python's formatting and import order
[group('python')]
fmt-check-python:
    {{ ruff }} format --check
    {{ ruff }} check --select I

# Lint Python with ruff, then type-check the CDK example with pyright against its
# locked environment (uv syncs .venv from uv.lock; it fetches packages the first time)
[doc("Lint Python with ruff; type-check the CDK example with pyright")]
[group('python')]
lint-python:
    {{ ruff }} check
    cd {{ python_example }} && uv sync --frozen --quiet && pyright

# --- Shell ----------------------------------------------------------------

# Format shell scripts with shfmt
[group('shell')]
fmt-shell:
    {{ files }} '*.sh' | xargs -0 -r shfmt -w

# Check shell scripts' formatting
[group('shell')]
fmt-check-shell:
    {{ files }} '*.sh' | xargs -0 -r shfmt -d

# Lint shell scripts with shellcheck
[group('shell')]
lint-shell:
    {{ files }} '*.sh' | xargs -0 -r shellcheck

# --- GitHub workflows -----------------------------------------------------

# Lint the workflows: actionlint (syntax, expressions, shellcheck on run steps),
# then zizmor (security: injection, credentials, unpinned actions), offline, on
# them and on the Dependabot config
[doc("Lint GitHub workflows with actionlint and zizmor, and the Dependabot config")]
[group('misc')]
lint-workflows:
    actionlint
    zizmor --offline --config {{ config / "zizmor.yml" }} .github/workflows .github/actions .github/dependabot.yml

# Which of build.yml's jobs each kind of change runs (scripts/ci-jobs.sh), and what
# publish-app.yml's weekly run publishes (scripts/app-release.sh, app-release-plan.sh)
[group('misc')]
test-ci:
    scripts/ci-jobs.test.sh
    scripts/app-release.test.sh
    scripts/app-release-plan.test.sh
    scripts/emulator-release.test.sh
    node --test scripts/fetch-verified.test.mjs

# --- TOML and justfile ----------------------------------------------------

# Format TOML files with taplo
[group('misc')]
fmt-toml:
    {{ files }} '*.toml' | xargs -0 -r env RUST_LOG=warn taplo fmt

# Check TOML files' formatting
[group('misc')]
fmt-check-toml:
    {{ files }} '*.toml' | xargs -0 -r env RUST_LOG=warn taplo fmt --check

# Spell-check code, comments and docs in every tracked file
[group('misc')]
lint-spelling:
    {{ files }} | xargs -0 -r typos --config {{ config / "typos.toml" }} --force-exclude

# Every npm dependency is pinned to an exact version (1.2.3 or 1.2.3-beta.4), never a
# range such as ^1.2.3, ~1.2.3 or 1, so a dependency moves only when someone bumps it
[doc("Check that every npm dependency is pinned to an exact version")]
[group('misc')]
lint-npm-pins:
    #!/usr/bin/env bash
    set -euo pipefail
    exact='^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$'
    ranged="$(
      {{ files }} '*package.json' | xargs -0 -r jq -r --arg exact "$exact" '
        [.dependencies, .devDependencies, .optionalDependencies, .peerDependencies]
        | add // {} | to_entries[] | select(.value | test($exact) | not)
        | "\(input_filename): \(.key)@\(.value)"'
    )"
    if [[ -n "$ranged" ]]; then
      echo "Pin these npm dependencies to exact versions:" >&2
      echo "$ranged" >&2
      exit 1
    fi

# Format the justfile
[group('misc')]
fmt-just:
    just --unstable --fmt

# Check the justfile's formatting
[group('misc')]
fmt-check-just:
    just --unstable --fmt --check

# --- End to end -----------------------------------------------------------

# Deploy the example app into a fresh emulator and verify it (mode: strip | emulator)
[group('e2e')]
e2e mode="strip": engine-deps fetch-catalog
    MODE="$1" test/e2e/run.sh
