# Development tasks. Every tool comes from the Nix dev shell (direnv loads it).
# Run `just` to list recipes, in this file's order (`just --list` sorts them). A
# recipe longer than a line or two runs a script named after it in scripts/just/
# (`just build-nix` runs scripts/just/build-nix.sh).
#
# Sections, in order, each a group in the list: main (run the app, and check
# your work), fmt, lint, test, install, dev, build and release. Within a
# section, a recipe that runs the others comes first.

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
# (its tsconfig includes them too): the CDK deployment test and the custom-console skill's scripts.
engine_extra := "../../test/cdk-deployment ../../.claude/skills/custom-console/scripts"
python_example := "examples/python-cdk"
config := justfile_directory() / ".config"
# Relative on purpose: Biome 2.6 skips the css.parser settings given an absolute path.
biome_config := "--config-path ../../.config/biome.json"
ruff := "ruff --config " + config / "ruff.toml"

# List recipes
default:
    @just --list --unsorted

# --- Main -----------------------------------------------------------------
# The everyday recipes: run the app, and check your work.

# Build and run the desktop app. It uses your real ~/.aws/emulator, so start
# instances on a spare port, not 9297
[doc("Build and run the desktop app (real ~/.aws/emulator; use a spare port)")]
[group('main')]
run: dev-bundle-app
    electron {{ desktop }}

# Run the desktop app on Vite's dev server, with hot reload for the UI. Restart it
# after changing src/desktop or the engine
[doc("Run the desktop app on Vite's dev server, with hot reload for the UI")]
[group('main')]
run-vite: npm-install-frontend npm-install-desktop npm-install-engine fetch-catalog
    scripts/just/run-vite.sh

# Fast checks while working: lints and unit tests
[group('main')]
verify: lint test-unit

# What check.yml runs on every change: lints, unit tests, the smoke test and the CDK deployment test
[group('main')]
check: lint test-unit test-smoke test-cdk-deployment

# --- Format ---------------------------------------------------------------

# Format everything
[group('fmt')]
fmt: fmt-typescript fmt-nix fmt-python fmt-shell fmt-toml fmt-just

# Check formatting without changing files (lint runs it): the same tools as
# fmt, each told only to report what it would change
[doc("Check formatting without changing files")]
[group('fmt')]
fmt-check:
    cd {{ engine_pkg }} && biome check {{ biome_config }} --linter-enabled=false . {{ engine_extra }}
    cd {{ frontend }} && biome check {{ biome_config }} --linter-enabled=false .
    cd {{ desktop }} && biome check {{ biome_config }} --linter-enabled=false .
    {{ files }} '*.nix' | xargs -0 -r nixfmt --check
    {{ ruff }} format --check
    {{ ruff }} check --select I
    {{ files }} '*.sh' | xargs -0 -r shfmt -d
    {{ files }} '*.toml' | xargs -0 -r env RUST_LOG=warn taplo fmt --check
    just --unstable --fmt --check

# Format TypeScript (and the JSON and CSS beside it) with Biome: the engine with
# the CDK deployment test and the skill's scripts, the frontend, the desktop app.
# Biome runs in each package's folder, since the config's paths (the
# components/ui override) are relative to it
[doc("Format TypeScript with Biome: the engine, the frontend and the desktop app")]
[group('fmt')]
fmt-typescript:
    cd {{ engine_pkg }} && biome check {{ biome_config }} --linter-enabled=false --write . {{ engine_extra }}
    cd {{ frontend }} && biome check {{ biome_config }} --linter-enabled=false --write .
    cd {{ desktop }} && biome check {{ biome_config }} --linter-enabled=false --write .

# Format Nix files with nixfmt
[group('fmt')]
fmt-nix:
    {{ files }} '*.nix' | xargs -0 -r nixfmt

# Format Python with ruff, and sort its imports
[group('fmt')]
fmt-python:
    {{ ruff }} format
    {{ ruff }} check --select I --fix

# Format shell scripts with shfmt
[group('fmt')]
fmt-shell:
    {{ files }} '*.sh' | xargs -0 -r shfmt -w

# Format TOML files with taplo
[group('fmt')]
fmt-toml:
    {{ files }} '*.toml' | xargs -0 -r env RUST_LOG=warn taplo fmt

# Format the justfile
[group('fmt')]
fmt-just:
    just --unstable --fmt

# --- Lint -----------------------------------------------------------------

# Lint everything: formatting, linters and type-checks (check.yml's lint job)
[group('lint')]
lint: fmt-check lint-typescript lint-nix lint-python lint-shell lint-workflows lint-spelling lint-npm-pins

# Lint TypeScript with Biome, then type-check each package with its own tsconfig
# and node_modules: the engine (with the CDK deployment test and the skill's
# scripts), the frontend, and the desktop app (it imports the UI's protocol types)
[doc("Lint TypeScript with Biome, then type-check the engine, the frontend and the desktop app")]
[group('lint')]
lint-typescript: npm-install-engine npm-install-frontend npm-install-desktop
    cd {{ engine_pkg }} && biome lint {{ biome_config }} . {{ engine_extra }} && npx tsc --noEmit -p .
    cd {{ frontend }} && biome lint {{ biome_config }} . && npx tsc -b
    cd {{ desktop }} && biome lint {{ biome_config }} . && npx tsc --noEmit -p .

# Lint Nix files: statix for anti-patterns, deadnix for unused code
[group('lint')]
lint-nix:
    {{ files }} '*.nix' | xargs -0 -r -n1 statix check
    {{ files }} '*.nix' | xargs -0 -r deadnix --fail

# Lint Python with ruff, then type-check the CDK example with pyright against its
# locked environment (uv syncs .venv from uv.lock; it fetches packages the first time)
[doc("Lint Python with ruff; type-check the CDK example with pyright")]
[group('lint')]
lint-python:
    {{ ruff }} check
    cd {{ python_example }} && uv sync --frozen --quiet && pyright

# Lint shell scripts with shellcheck
[group('lint')]
lint-shell:
    {{ files }} '*.sh' | xargs -0 -r shellcheck

# Lint the workflows: actionlint (syntax, expressions, shellcheck on run steps),
# then zizmor (security: injection, credentials, unpinned actions), offline, on
# them and on the Dependabot config
[doc("Lint GitHub workflows with actionlint and zizmor, and the Dependabot config")]
[group('lint')]
lint-workflows:
    actionlint
    zizmor --offline --config {{ config / "zizmor.yml" }} .github/workflows .github/actions .github/dependabot.yml

# Spell-check code, comments and docs in every tracked file
[group('lint')]
lint-spelling:
    {{ files }} | xargs -0 -r typos --config {{ config / "typos.toml" }} --force-exclude

# Every npm dependency is pinned to an exact version (1.2.3 or 1.2.3-beta.4), never a
# range such as ^1.2.3, ~1.2.3 or 1, so a dependency moves only when someone bumps it
[doc("Check that every npm dependency is pinned to an exact version")]
[group('lint')]
lint-npm-pins:
    scripts/just/lint-npm-pins.sh

# --- Test -----------------------------------------------------------------

# Unit tests: the engine, the UI, the desktop app and CI's scripts (check.yml's test-unit job)
[group('test')]
test-unit: test-engine test-frontend test-desktop test-ci

# Engine tests (node:test, plain Node); pass extra flags, e.g. `just test-engine --test-name-pattern strip`
[group('test')]
test-engine *args: npm-install-engine fetch-catalog
    cd {{ engine_pkg }} && node --test --test-reporter=spec --test-concurrency=1 "$@" "test/**/*.test.ts"

# The UI's unit tests (node:test, plain Node): its plain functions, no React
[group('test')]
test-frontend *args: npm-install-frontend
    cd {{ frontend }} && node --test --test-reporter=spec "$@" "test/**/*.test.ts"

# The main process's security checks (src/guards.ts), under plain Node: no Electron
[group('test')]
test-desktop *args: npm-install-desktop
    cd {{ desktop }} && node --test --test-reporter=spec "$@" "test/**/*.test.ts"

# Tests of CI's scripts: what build.yml and publish-app.yml do (app-*.sh,
# delete-draft-releases.sh), and the emulator release's refusals (emulator-release.sh)
[doc("Tests of CI's scripts (app-*.sh, delete-draft-releases.sh, emulator-release.sh, fetch-verified.mjs)")]
[group('test')]
test-ci:
    scripts/app-release.test.sh
    scripts/app-build-plan.test.sh
    scripts/app-publish-pick.test.sh
    scripts/app-packages.test.sh
    scripts/app-release-notes.test.sh
    scripts/delete-draft-releases.test.sh
    scripts/emulator-release.test.sh
    node --test scripts/fetch-verified.test.mjs

# Drive the app built from source end to end under a virtual display
# (src/desktop/test/smoke.mjs; check.yml's test-smoke job): start an instance on port,
# drive every custom console, the catalog, the generic consoles and Deploy, quit, then
# start one on port+1 and kill Electron. A temporary HOME keeps it off ~/.aws/emulator.
# With AWS_EMULATOR_UI_TEST_DOCKER=1 it first runs the engine's real-Docker test (which
# builds the container image), and with SMOKE_CONTAINER=1 also starts a container instance
[doc("Drive the app built from source end to end under a virtual display")]
[group('test')]
test-smoke port="9481": dev-bundle-app
    just test-engine --test-name-pattern "real Docker"
    scripts/just/test-smoke.sh "$1"

# Deploy the example CDK app into a fresh emulator and verify it (test/cdk-deployment;
# check.yml's test-cdk-deployment job). mode: strip, or emulator (keeps custom
# resources; expected to fail until the emulator catches up)
[doc("Deploy the example CDK app into a fresh emulator and verify it (mode: strip | emulator)")]
[group('test')]
test-cdk-deployment mode="strip": npm-install-engine fetch-catalog
    MODE="$1" test/cdk-deployment/run.sh

# The launch test (src/desktop/test/smoke-launch.mjs) on the app built from source, as
# macOS and Windows see it: no aws-emulator on the app's PATH and no Docker answering,
# so it says what to install
[doc("The launch test on the app built from source, as macOS and Windows see it")]
[group('test')]
test-launch: dev-bundle-app
    scripts/just/test-launch.sh

# --- Install --------------------------------------------------------------
# Each package's npm libraries, from its own package-lock.json (the tools, such
# as node, biome and electron, come from the dev shell, pinned by flake.lock).
# Recipes depend on these, and each does nothing when node_modules is up to date.

# Install the engine's node_modules from its lockfile when it changed
[group('install')]
npm-install-engine:
    cd {{ engine_pkg }} && if [[ ! node_modules/.package-lock.json -nt package-lock.json ]]; then npm ci --ignore-scripts --no-audit --no-fund; fi

# Install node_modules from the lockfile when it changed, and link the UI SDK
# skill it ships into .claude/skills (for Claude Code; gitignored)
[doc("Install the UI's node_modules when the lockfile changed; link the UI SDK skill")]
[group('install')]
npm-install-frontend:
    cd {{ frontend }} && if [[ ! node_modules/.package-lock.json -nt package-lock.json ]]; then npm ci --ignore-scripts --no-audit --no-fund; fi
    mkdir -p .claude/skills && ln -sfn ../../{{ frontend }}/node_modules/@ui-sdk/core/skills/ui-sdk .claude/skills/ui-sdk

# Install node_modules from the lockfile when it changed. Electron itself comes
# from the dev shell, so skip npm's binary download
[doc("Install the desktop app's node_modules when the lockfile changed")]
[group('install')]
npm-install-desktop:
    cd {{ desktop }} && if [[ ! node_modules/.package-lock.json -nt package-lock.json ]]; then ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --ignore-scripts --no-audit --no-fund; fi

# --- Dev ------------------------------------------------------------------

# Bundle the app from source, for run, test-smoke and test-launch (no package;
# see build): the frontend with Vite (into src/desktop/renderer), then the main
# process with esbuild: the engine, the preload, the watchdog, the deploy
# worker, the catalogs and the CDK toolkit (into src/desktop/dist)
[doc("Bundle the app from source: the frontend, then the main process with the engine (no package)")]
[group('dev')]
dev-bundle-app: npm-install-frontend npm-install-desktop npm-install-engine fetch-catalog
    cd {{ frontend }} && npm run build
    cd {{ desktop }} && npm run build

# Add shadcn components (pinned CLI, this project's components.json), e.g. `just dev-add-ui tabs`
[group('dev')]
dev-add-ui +components: npm-install-frontend
    cd {{ frontend }} && npx shadcn add "$@"

# --- Build ----------------------------------------------------------------
# The packages: the flake's (build-nix.yml), and each platform's without Nix.
# build.yml builds each of those on a runner of its own platform and
# architecture with the scripts these recipes call (its runners have no just);
# the recipes are for trying one on such a machine. Each builds this machine's
# architecture into .aws-emulator-ui/packages.

# The flake's package, as `nix run github:AndrewFarber/aws-emulator-ui` builds it
# (build-nix.yml, nightly): evaluate the flake, fetch every npm dependency by its
# lockfile's integrity hash (importNpmLock), build the package and the CDK CLI, then
# open the package and check it starts (src/desktop/test/smoke-launch.mjs)
[doc("Build the flake's package and check it starts (build-nix.yml, nightly)")]
[group('build')]
build-nix: npm-install-desktop
    scripts/just/build-nix.sh

# The .deb, then installed with apt and launched (Debian or Ubuntu; build.yml's build-deb)
[group('build')]
build-deb:
    scripts/package-desktop.sh linux .aws-emulator-ui/packages
    sudo apt-get install --yes ./.aws-emulator-ui/packages/aws-emulator-ui_*.deb
    scripts/test-launch.sh linux

# The .dmg, and its app launched (macOS; build.yml's build-macos)
[group('build')]
build-macos:
    scripts/package-desktop.sh darwin .aws-emulator-ui/packages
    scripts/test-launch.sh darwin

# The installer, and its app launched (Windows, in Git Bash; build.yml's build-windows)
[group('build')]
build-windows:
    scripts/package-desktop.sh win32 .aws-emulator-ui/packages
    scripts/test-launch.sh win32

# --- Emulator release and catalog -----------------------------------------

# Move to another AWS Emulator release (the newest LTS one, or the one given):
# checks AWS's signature on its packages, writes src/engine/container/release.json
# and ships its published catalog (see scripts/emulator-release.sh; needs gh).
# Open a pull request with both; reload the dev shell for its aws-emulator.
[doc("Move to the newest (or given) AWS Emulator release, with its catalog (needs gh)")]
[group('release')]
emulator-release *release:
    scripts/emulator-release.sh "$@"
    just fetch-catalog

# Point the app at the published catalog of the release
# src/engine/container/release.json names, after checking its attestation:
# rewrites src/engine/shipped-catalog.json (see scripts/ship-catalog.sh; needs
# gh). `just emulator-release` runs it.
[doc("Ship the published catalog of the pinned AWS Emulator release (needs gh)")]
[group('release')]
ship-catalog:
    scripts/ship-catalog.sh
    just fetch-catalog

# Link the shipped catalog's files at src/engine/catalogs: the ones
# src/engine/shipped-catalog.json names, fetched from its GitHub release by
# their hashes (nix/catalog.nix). Nothing to do when the link is there already:
# a published catalog never changes.
[doc("Link the shipped catalog's files at src/engine/catalogs (needs network once)")]
[group('release')]
fetch-catalog:
    scripts/just/fetch-catalog.sh

# Extract the pinned AWS Emulator release's catalog (or the given one's) from
# its own source into .aws-emulator-ui/extracted, to try an extractor change
# (needs network; see scripts/catalog.sh). Only publish-catalog.yml publishes
# catalogs.
[doc("Extract the pinned AWS Emulator release's catalog, to try the extractor")]
[group('release')]
catalog *release:
    scripts/catalog.sh .aws-emulator-ui/extracted "$@"
