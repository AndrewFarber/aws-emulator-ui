#!/usr/bin/env bash
# Tests scripts/app-release.sh: the tag of the app's GitHub release, from the
# app's version and the shipped catalog's release, and its refusals. Runs it on
# throwaway checkouts holding only those files. `just test-ci` runs it.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/app-release.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

failures=0

# Makes a checkout at $work/<name> with the given version and, when a release
# is given, a shipped-catalog.json naming it.
checkout() {
  local root="$work/$1"
  local version="$2"
  mkdir -p "$root/src/desktop" "$root/src/engine"
  jq -n --arg version "$version" '{name: "aws-emulator-ui", version: $version}' \
    >"$root/src/desktop/package.json"
  if [ $# -eq 3 ]; then
    jq -n --arg release "$3" '{release: $release, files: {}}' \
      >"$root/src/engine/shipped-catalog.json"
  fi
}

# Runs the script on a checkout and compares its output with the expected one.
expect_output() {
  local name="$1"
  local expected="$2"
  local actual
  actual="$("$script" "$work/$name")"
  if [ "$actual" = "$expected" ]; then
    echo "ok: $name"
  else
    echo "FAIL: $name: expected"
    echo "$expected"
    echo "got"
    echo "$actual"
    failures=$((failures + 1))
  fi
}

# Runs the script on a checkout and expects it to refuse.
expect_refusal() {
  local name="$1"
  if "$script" "$work/$name" >/dev/null 2>&1; then
    echo "FAIL: $name: expected a refusal"
    failures=$((failures + 1))
  else
    echo "ok: $name refused"
  fi
}

checkout "one catalog" 0.0.1 1.0.1325
expect_output "one catalog" "version=0.0.1
release=1.0.1325
tag=app-0.0.1-emulator-1.0.1325"

checkout "no catalog" 0.0.1
expect_refusal "no catalog"

checkout "a manifest naming no release" 0.0.1 ""
expect_refusal "a manifest naming no release"

checkout "a release that isn't one" 0.0.1 latest
expect_refusal "a release that isn't one"

checkout "a version that isn't one" 0.0.1-beta 1.0.1325
expect_refusal "a version that isn't one"

if [ "$failures" -ne 0 ]; then
  echo "$failures failed"
  exit 1
fi
