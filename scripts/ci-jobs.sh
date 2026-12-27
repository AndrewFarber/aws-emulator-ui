#!/usr/bin/env bash
# Decides which of build.yml's jobs run, and writes check, package, e2e, deb and
# platforms (true or false) to $GITHUB_OUTPUT. CI only; build.yml's changes job runs it.
#
#   a candidate flake.lock (update-lock.yml), or run by hand: every job
#   nightly (schedule): every job, unless main's HEAD already passed a nightly run
#   a pull request or a push: check always, the others by the files changed
#     since BASE (the pull request's base, or the commit before the push)
#
# Environment: EVENT (github.event_name), LOCK_GIVEN (true when update-lock.yml
# passed a lock), BASE, GH_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_OUTPUT.
set -euo pipefail

# Files that change what every job runs: the flake (nixpkgs, Electron), the
# AWS Emulator release (the dev shell's emulator and the container image), the
# shipped catalog (every package holds it), the recipes, and CI itself.
every_job='^(flake\.(nix|lock)$|nix/|src/engine/container/release\.json$|src/engine/shipped-catalog\.json$|justfile$|\.github/workflows/build\.yml$|\.github/actions/|scripts/ci-jobs\.sh$)'
# The app's code (engine, UI, desktop): build the packages and drive the Nix
# package.
package_job='^src/'
# What the end-to-end deployment runs: the engine, the example app, its driver.
e2e_job='^(src/engine/|examples/|test/e2e/)'
# What only the .deb packages: Forge, its maintainer scripts, the bundle and
# the desktop app's npm packages.
deb_job='^src/desktop/(deb/|forge\.config\.mjs$|build\.mjs$|package(-lock)?\.json$)'
# The macOS and Windows packages: the app's code, and the scripts that build
# them without Nix.
platforms_job='^(src/|scripts/(package-desktop\.sh|make-dmg\.sh|launch-test\.sh|fetch-(catalog|electron|verified)\.mjs)$)'

check=false
package=false
e2e=false
deb=false
platforms=false

run_every_job() {
  echo "$1: every job runs"
  check=true
  package=true
  e2e=true
  deb=true
  platforms=true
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
  passed="$(gh run list --repo "$GITHUB_REPOSITORY" --workflow build.yml --branch main \
    --event schedule --status success --limit 1 --json headSha --jq '.[0].headSha // ""')"
  if [ "$passed" = "$GITHUB_SHA" ]; then
    echo "nightly: $GITHUB_SHA already passed a nightly run; nothing runs"
  else
    run_every_job "nightly"
  fi
elif ! git cat-file -e "$BASE^{commit}" 2>/dev/null; then
  run_every_job "no commit '$BASE' to compare with"
else
  changed="$(git diff --name-only "$BASE" HEAD)"
  echo "changed since $BASE:"
  while read -r file; do
    echo "  $file"
  done <<<"$changed"
  check=true
  if changed_matches "$every_job"; then
    run_every_job "the flake, the justfile or CI changed"
  else
    if changed_matches "$package_job"; then
      package=true
    fi
    if changed_matches "$e2e_job"; then
      e2e=true
    fi
    if changed_matches "$deb_job"; then
      deb=true
    fi
    if changed_matches "$platforms_job"; then
      platforms=true
    fi
  fi
fi

echo "check=$check package=$package e2e=$e2e deb=$deb platforms=$platforms"
{
  echo "check=$check"
  echo "package=$package"
  echo "e2e=$e2e"
  echo "deb=$deb"
  echo "platforms=$platforms"
} >>"$GITHUB_OUTPUT"
