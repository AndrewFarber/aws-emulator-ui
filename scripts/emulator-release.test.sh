#!/usr/bin/env bash
# Tests scripts/emulator-release.sh's refusals, which need no network: a
# release that isn't one, and a release older than the one pinned. (Moving
# for real downloads AWS's packages; `just emulator-release` does that.)
# `just test-ci` runs it.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/emulator-release.sh"
pinned="$(jq -r .release "$(dirname "$0")/../src/engine/container/release.json")"
IFS=. read -r major minor patch <<<"$pinned"
older="$major.$minor.$((patch - 1))"

failures=0

# Runs the script with one argument and expects it to fail, saying why.
expect_refusal() {
  local name="$1"
  local argument="$2"
  local reason="$3"
  local out
  if out="$("$script" "$argument" 2>&1)"; then
    echo "FAIL: $name: it succeeded"
    failures=$((failures + 1))
  elif grep -qF "$reason" <<<"$out"; then
    echo "ok: $name"
  else
    echo "FAIL: $name: expected '$reason', got: $out"
    failures=$((failures + 1))
  fi
}

expect_refusal "not a release" "1.0" "isn't a release like"
expect_refusal "an older release" "$older" "refusing to move from $pinned to the older $older"

if [ "$failures" -ne 0 ]; then
  echo "$failures failed"
  exit 1
fi
