#!/usr/bin/env bash
# Decides which of check.yml's jobs run, and writes lint, unit-test, smoke-test
# and cdk-deployment-test (true or false) to $GITHUB_OUTPUT. CI only;
# check.yml's changes job runs it.
#
#   a candidate flake.lock (update-lock.yml), run by hand, or called by
#   build.yml (its nightly run): every job
#   a pull request or a push: lint and unit-test always, the others by the
#     files changed since BASE (the pull request's base, or the commit before
#     the push)
#
# Environment: EVENT (github.event_name; a called workflow gets its caller's),
# LOCK_GIVEN (true when update-lock.yml passed a lock), BASE, GITHUB_OUTPUT.
set -euo pipefail

# Files that change what every job runs: the flake (nixpkgs, Electron), the
# AWS Emulator release (the dev shell's emulator and the container image), the
# shipped catalog, the recipes, and CI itself.
every_job='^(flake\.(nix|lock)$|nix/|src/engine/container/release\.json$|src/engine/shipped-catalog\.json$|justfile$|\.github/workflows/check\.yml$|\.github/actions/|scripts/ci-jobs\.sh$)'
# The app's code (engine, UI, desktop): the smoke test drives the app built from it.
smoke_test_job='^src/'
# What the CDK deployment test runs: the engine, the example app, its driver.
cdk_deployment_test_job='^(src/engine/|examples/|test/cdk-deployment/)'

lint=false
unit_test=false
smoke_test=false
cdk_deployment_test=false

run_every_job() {
  echo "$1: every job runs"
  lint=true
  unit_test=true
  smoke_test=true
  cdk_deployment_test=true
}

# Whether any changed file matches the pattern.
changed_matches() {
  grep -qE "$1" <<<"$changed"
}

if [ "$LOCK_GIVEN" = true ]; then
  run_every_job "a candidate flake.lock"
elif [ "$EVENT" = workflow_dispatch ]; then
  run_every_job "run by hand"
elif [ "$EVENT" = schedule ]; then
  run_every_job "the nightly build"
elif ! git cat-file -e "$BASE^{commit}" 2>/dev/null; then
  run_every_job "no commit '$BASE' to compare with"
else
  changed="$(git diff --name-only "$BASE" HEAD)"
  echo "changed since $BASE:"
  while read -r file; do
    echo "  $file"
  done <<<"$changed"
  lint=true
  unit_test=true
  if changed_matches "$every_job"; then
    run_every_job "the flake, the emulator release, the justfile or CI changed"
  else
    if changed_matches "$smoke_test_job"; then
      smoke_test=true
    fi
    if changed_matches "$cdk_deployment_test_job"; then
      cdk_deployment_test=true
    fi
  fi
fi

echo "lint=$lint unit-test=$unit_test smoke-test=$smoke_test cdk-deployment-test=$cdk_deployment_test"
{
  echo "lint=$lint"
  echo "unit-test=$unit_test"
  echo "smoke-test=$smoke_test"
  echo "cdk-deployment-test=$cdk_deployment_test"
} >>"$GITHUB_OUTPUT"
