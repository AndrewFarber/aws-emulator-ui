# Development tasks. Every tool comes from the Nix dev shell (direnv loads it).
# Run `just` to list recipes.

set shell := ["bash", "-euo", "pipefail", "-c"]

# Recipe arguments reach the shell as "$1", "$@" (quoted), never pasted into the
# command line, so an argument can't inject shell code or be split on spaces.
set positional-arguments

# Tracked and new (not ignored) files matching a pattern, NUL-separated.
files := "git ls-files -z --cached --others --exclude-standard"
frontend := "src/frontend"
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
fmt: fmt-go fmt-web fmt-nix fmt-python fmt-shell fmt-toml fmt-just

# Check formatting without changing files
[group('all')]
fmt-check: fmt-check-go fmt-check-web fmt-check-nix fmt-check-python fmt-check-shell fmt-check-toml fmt-check-just

# Lint everything
[group('all')]
lint: lint-go lint-web lint-nix lint-python lint-shell lint-spelling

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

# Build the UI into the Go module, where slipwork embeds it
[group('web')]
build-web: web-deps
    cd {{ frontend }} && npm run build

# API on :9296 plus Vite with hot reload on :5173; args go to `slipwork ui`, e.g. --emulator-port 9300
[group('web')]
dev-web *args: web-deps
    #!/usr/bin/env bash
    set -euo pipefail
    slipwork ui --dev "$@" &
    trap 'kill $!' EXIT
    cd {{ frontend }} && npx vite

# Add shadcn components (pinned CLI, this project's components.json), e.g. `just ui-add tabs`
[group('web')]
ui-add +components: web-deps
    cd {{ frontend }} && npx shadcn add "$@"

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

# Build the packaged binaries (slipwork, aws-cdk, aws-emulator)
[group('nix')]
build:
    nix build .#slipwork .#aws-cdk .#aws-emulator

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
