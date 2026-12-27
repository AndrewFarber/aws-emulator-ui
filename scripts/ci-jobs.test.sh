#!/usr/bin/env bash
# Tests scripts/ci-jobs.sh: which of check.yml's jobs run for each kind of run
# and each kind of change. Runs it in a throwaway Git repository.
# `just test-ci` runs it.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/ci-jobs.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

repo="$work/repo"
git init --quiet "$repo"
cd "$repo"
git config user.name test
git config user.email test@example.com
git config commit.gpgsign false
git commit --quiet --allow-empty -m base
base="$(git rev-parse HEAD)"

failures=0

# Commits one file at the path, on top of base.
commit_file() {
  git checkout --quiet --detach "$base"
  mkdir -p "$(dirname "$1")"
  echo changed >"$1"
  git add "$1"
  git commit --quiet -m "change $1"
}

# Runs ci-jobs.sh with the given event and base, and compares what it decided
# with the expected "lint=… unit-test=… smoke-test=… cdk-deployment-test=…".
expect() {
  local name="$1" event="$2" lock_given="$3" base_commit="$4" want="$5"
  local output="$work/output"
  : >"$output"
  EVENT="$event" LOCK_GIVEN="$lock_given" BASE="$base_commit" GITHUB_OUTPUT="$output" \
    "$script" >/dev/null
  local got
  got="$(tr '\n' ' ' <"$output" | sed 's/ $//')"
  if [ "$got" = "$want" ]; then
    echo "ok: $name"
  else
    echo "FAIL: $name: want '$want', got '$got'"
    failures=$((failures + 1))
  fi
}

always="lint=true unit-test=true smoke-test=false cdk-deployment-test=false"
all="lint=true unit-test=true smoke-test=true cdk-deployment-test=true"

commit_file README.md
expect "docs only: lint and unit tests" pull_request false "$base" "$always"

commit_file src/frontend/src/app.tsx
expect "the UI: and the smoke test" pull_request false "$base" \
  "lint=true unit-test=true smoke-test=true cdk-deployment-test=false"

commit_file src/engine/src/engine.ts
expect "the engine: and both tests" push false "$base" "$all"

commit_file examples/python-cdk/app.py
expect "the example app: and the CDK deployment test" push false "$base" \
  "lint=true unit-test=true smoke-test=false cdk-deployment-test=true"

commit_file test/cdk-deployment/run.sh
expect "the CDK deployment test's driver: and that test" pull_request false "$base" \
  "lint=true unit-test=true smoke-test=false cdk-deployment-test=true"

commit_file scripts/package-desktop.sh
expect "packaging: lint and unit tests (build.yml builds packages)" pull_request false "$base" "$always"

commit_file src/engine/shipped-catalog.json
expect "the shipped catalog: every job" push false "$base" "$all"

commit_file src/engine/container/release.json
expect "the emulator release: every job" pull_request false "$base" "$all"

commit_file flake.lock
expect "flake.lock: every job" push false "$base" "$all"

commit_file nix/aws-emulator-ui.nix
expect "nix/: every job" pull_request false "$base" "$all"

commit_file .github/workflows/check.yml
expect "check.yml: every job" pull_request false "$base" "$all"

commit_file .github/workflows/build.yml
expect "another workflow: lint and unit tests" pull_request false "$base" "$always"

expect "an unknown base: every job" push false 0000000000000000000000000000000000000000 "$all"
expect "a candidate flake.lock: every job" workflow_call true "" "$all"
expect "run by hand: every job" workflow_dispatch false "" "$all"
expect "called by the nightly build: every job" schedule false "" "$all"

if [ "$failures" -gt 0 ]; then
  echo "$failures failed" >&2
  exit 1
fi
