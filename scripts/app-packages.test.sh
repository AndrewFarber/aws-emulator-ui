#!/usr/bin/env bash
# Tests scripts/app-packages.sh: the six packages' SHA256SUMS, and its refusals
# of a folder missing one or holding another aws-emulator-ui_* file. Runs it on
# throwaway folders. `just test-ci` runs it.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/app-packages.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

failures=0

packages=(
  aws-emulator-ui_amd64.deb
  aws-emulator-ui_arm64.deb
  aws-emulator-ui_macos_arm64.dmg
  aws-emulator-ui_macos_x64.dmg
  aws-emulator-ui_windows_x64.exe
  aws-emulator-ui_windows_arm64.exe
)

# Makes a folder at $work/<name> holding every package, each its own name.
folder() {
  mkdir -p "$work/$1"
  for package in "${packages[@]}"; do
    echo "$package" >"$work/$1/$package"
  done
}

pass() {
  echo "ok: $1"
}

fail() {
  echo "FAIL: $1"
  failures=$((failures + 1))
}

# Runs the script on a folder and checks it refuses it, saying why.
expect_refusal() {
  local name="$1"
  local message="$2"
  local stderr
  if stderr="$("$script" "$work/$name" 2>&1 >/dev/null)"; then
    fail "$name: it was accepted"
  elif [[ "$stderr" != *"$message"* ]]; then
    fail "$name: expected '$message', got '$stderr'"
  else
    pass "$name"
  fi
}

folder complete
# Another file beside the packages isn't one of them.
echo notes >"$work/complete/notes.md"
sums="$("$script" "$work/complete")"
expected="$(cd "$work/complete" && sha256sum "${packages[@]}")"
if [ "$sums" = "$expected" ]; then
  pass "complete: the six packages' SHA256SUMS"
else
  fail "complete: expected"$'\n'"$expected"$'\n'"got"$'\n'"$sums"
fi

folder missing
rm "$work/missing/aws-emulator-ui_macos_x64.dmg"
expect_refusal missing "no aws-emulator-ui_macos_x64.dmg"

folder extra
echo extra >"$work/extra/aws-emulator-ui_riscv64.deb"
expect_refusal extra "aws-emulator-ui_riscv64.deb in $work/extra isn't one of the packages"

if [ "$failures" -gt 0 ]; then
  echo "$failures failed" >&2
  exit 1
fi
