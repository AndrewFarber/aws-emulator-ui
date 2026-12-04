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
engine := justfile_directory() / ".slipwork/bin/slipwork-engine"
config := justfile_directory() / ".config"
# Relative on purpose: Biome 2.6 skips the css.parser settings given an absolute path.
biome_config := "--config-path ../../.config/biome.json"
ruff := "ruff --config " + config / "ruff.toml"
golangci := "golangci-lint --config " + config / "golangci.yml"

# List recipes
default:
    @just --list

# Format everything
[group('all')]
fmt: fmt-go fmt-web fmt-desktop fmt-nix fmt-python fmt-shell fmt-toml fmt-just

# Check formatting without changing files
[group('all')]
fmt-check: fmt-check-go fmt-check-web fmt-check-desktop fmt-check-nix fmt-check-python fmt-check-shell fmt-check-toml fmt-check-just

# Lint everything
[group('all')]
lint: lint-go lint-web lint-desktop lint-nix lint-python lint-shell lint-spelling

# Run unit tests
[group('all')]
test: test-go

# Fast checks for every change: formatting, lints, unit tests (the Stop hook runs this)
[group('all')]
verify: fmt-check lint test

# Everything CI should run: verify, plus flake evaluation
[group('all')]
check: verify nix-check

# --- Go -------------------------------------------------------------------

[group('go')]
fmt-go:
    {{ golangci }} fmt

[group('go')]
fmt-check-go:
    {{ golangci }} fmt --diff

[group('go')]
lint-go:
    {{ golangci }} run ./...

# Go unit tests; pass extra flags, e.g. `just test-go -run Strip -v`
[group('go')]
test-go *args:
    go test "$@" ./...

# Regenerate the protocol's TypeScript types from the engine's Go types; a Go
# test fails while src/frontend/src/api/types.ts is stale
[group('go')]
types:
    go run ./src/engine/cmd/slipwork-typegen src/frontend/src/api/types.ts

# Extract the catalog of the pinned AWS Emulator release from its own source
# (needs network; see scripts/catalog.sh). Run after `just update-emulator`.
[group('go')]
catalog:
    scripts/catalog.sh

# --- Web UI (src/frontend) ------------------------------------------------

# Install node_modules from the lockfile when it changed, and link the UI SDK
# skill it ships into .claude/skills (for Claude Code; gitignored)
[group('web')]
web-deps:
    cd {{ frontend }} && if [[ ! node_modules/.package-lock.json -nt package-lock.json ]]; then npm ci --no-audit --no-fund; fi
    mkdir -p .claude/skills && ln -sfn ../../{{ frontend }}/node_modules/@ui-sdk/core/skills/ui-sdk .claude/skills/ui-sdk

[group('web')]
fmt-web:
    cd {{ frontend }} && biome check {{ biome_config }} --linter-enabled=false --write .

[group('web')]
fmt-check-web:
    cd {{ frontend }} && biome check {{ biome_config }} --linter-enabled=false .

# Biome lint, then type-check
[group('web')]
lint-web: web-deps
    cd {{ frontend }} && biome lint {{ biome_config }} . && npx tsc -b

# Add shadcn components (pinned CLI, this project's components.json), e.g. `just ui-add tabs`
[group('web')]
ui-add +components: web-deps
    cd {{ frontend }} && npx shadcn add "$@"

# --- Desktop app (src/desktop) -------------------------------------------

# Install node_modules from the lockfile when it changed. Electron itself comes
# from the dev shell, so skip npm's binary download
[group('desktop')]
desktop-deps:
    cd {{ desktop }} && if [[ ! node_modules/.package-lock.json -nt package-lock.json ]]; then ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --no-audit --no-fund; fi

[group('desktop')]
fmt-desktop:
    cd {{ desktop }} && biome check {{ biome_config }} --linter-enabled=false --write .

[group('desktop')]
fmt-check-desktop:
    cd {{ desktop }} && biome check {{ biome_config }} --linter-enabled=false .

# Biome lint, then type-check (the desktop app imports the UI's protocol types)
[group('desktop')]
lint-desktop: desktop-deps
    cd {{ desktop }} && biome lint {{ biome_config }} . && npx tsc --noEmit -p .

# Build the desktop app: slipwork-engine (into .slipwork/bin), the UI (into
# src/desktop/renderer), then the main process and preload (into src/desktop/dist)
[group('desktop')]
build-desktop: web-deps desktop-deps
    go build -o "{{ engine }}" ./src/engine/cmd/slipwork-engine
    cd {{ frontend }} && npm run build
    cd {{ desktop }} && npm run build

# Build and run the desktop app. It uses your real ~/.aws/emulator, so start
# instances on a spare port, not 9297
[group('desktop')]
desktop: build-desktop
    SLIPWORK_ENGINE="{{ engine }}" electron {{ desktop }}

# Run the desktop app on Vite's dev server, with hot reload for the UI. Restart it
# after changing src/desktop or the engine
[group('desktop')]
dev-desktop: web-deps desktop-deps
    #!/usr/bin/env bash
    set -euo pipefail
    go build -o "{{ engine }}" ./src/engine/cmd/slipwork-engine
    (cd {{ desktop }} && npm run build)
    (cd {{ frontend }} && npx vite) &
    trap 'kill $!' EXIT
    SLIPWORK_ENGINE="{{ engine }}" SLIPWORK_DEV_URL=http://localhost:5173 electron {{ desktop }}

# Drive the built app end to end under a virtual display (src/desktop/test/smoke.mjs):
# start an instance on port (and port+1), use S3, quit, kill. A temporary HOME keeps
# it off ~/.aws/emulator
[group('desktop')]
smoke-desktop port="9481": build-desktop
    SLIPWORK_ENGINE="{{ engine }}" SLIPWORK_RENDERER_DIR="{{ justfile_directory() }}/{{ desktop }}/renderer" \
      ELECTRON_PATH="$(readlink -f "$(command -v electron)")" SMOKE_PORT="$1" \
      SMOKE_SCREENSHOTS="{{ justfile_directory() }}/.slipwork/smoke" \
      xvfb-run -a -s "-screen 0 1600x1200x24" node {{ desktop }}/test/smoke.mjs

# The same smoke test against the Nix package (.#slipwork-desktop), as CI runs it
[group('desktop')]
smoke-desktop-package port="9481": desktop-deps
    #!/usr/bin/env bash
    set -euo pipefail
    nix build .#slipwork-desktop -o .slipwork/package
    app="$(readlink -f .slipwork/package)"
    # The wrapper's settings: the engine and the built UI, from the Nix store.
    eval "$(grep '^export SLIPWORK_' "$app/bin/slipwork-desktop")"
    ELECTRON_PATH="$(readlink -f "$(command -v electron)")" SMOKE_APP_DIR="$app/share/slipwork-desktop" \
      SMOKE_PORT="$1" SMOKE_SCREENSHOTS="$PWD/.slipwork/smoke" \
      xvfb-run -a -s "-screen 0 1600x1200x24" node {{ desktop }}/test/smoke.mjs

# --- Nix ------------------------------------------------------------------

[group('nix')]
fmt-nix:
    {{ files }} '*.nix' | xargs -0 -r nixfmt

[group('nix')]
fmt-check-nix:
    {{ files }} '*.nix' | xargs -0 -r nixfmt --check

[group('nix')]
lint-nix:
    {{ files }} '*.nix' | xargs -0 -r -n1 statix check
    {{ files }} '*.nix' | xargs -0 -r deadnix --fail

# Evaluate the flake (packages, dev shell)
[group('nix')]
nix-check:
    nix flake check --no-build

# Build the packages (slipwork, slipwork-desktop, aws-cdk, aws-emulator)
[group('nix')]
build:
    nix build .#slipwork .#slipwork-desktop .#aws-cdk .#aws-emulator

# Pin AWS Emulator to the latest release (or a given version), signature-checked
[group('nix')]
update-emulator version="":
    scripts/update-aws-emulator.sh "$1"

# --- Python ---------------------------------------------------------------

[group('python')]
fmt-python:
    {{ ruff }} format
    {{ ruff }} check --select I --fix

[group('python')]
fmt-check-python:
    {{ ruff }} format --check
    {{ ruff }} check --select I

[group('python')]
lint-python:
    {{ ruff }} check

# --- Shell ----------------------------------------------------------------

[group('shell')]
fmt-shell:
    {{ files }} '*.sh' | xargs -0 -r shfmt -w

[group('shell')]
fmt-check-shell:
    {{ files }} '*.sh' | xargs -0 -r shfmt -d

[group('shell')]
lint-shell:
    {{ files }} '*.sh' | xargs -0 -r shellcheck

# --- TOML and justfile ----------------------------------------------------

[group('misc')]
fmt-toml:
    {{ files }} '*.toml' | xargs -0 -r env RUST_LOG=warn taplo fmt

[group('misc')]
fmt-check-toml:
    {{ files }} '*.toml' | xargs -0 -r env RUST_LOG=warn taplo fmt --check

# Spell-check code, comments and docs in every tracked file
[group('misc')]
lint-spelling:
    {{ files }} | xargs -0 -r typos --config {{ config / "typos.toml" }} --force-exclude

[group('misc')]
fmt-just:
    just --unstable --fmt

[group('misc')]
fmt-check-just:
    just --unstable --fmt --check

# --- End to end -----------------------------------------------------------

# Deploy the example app into a fresh emulator and verify it (mode: strip | emulator)
[group('e2e')]
e2e mode="strip":
    MODE="$1" test/e2e/run.sh
