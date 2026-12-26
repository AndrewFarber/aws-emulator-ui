#!/usr/bin/env bash
# Tests scripts/container-release.sh: release.json from aws-emulator-nix's
# sources.json, and its refusals. `just test-ci` runs it.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/container-release.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

failures=0
amd64_sha="01af4dcab54fc57703fca15baa13251d7c5e7552e8309905ea9f90a16d139a41"
arm64_sha="dc3859eb15fd0e096d62aca22313fae4bf10029271760c179acf1983199d3ba7"
downloads="https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS"

# Writes $work/<name>.json: a sources.json pinning both systems, then the
# jq filter given (if any) applied to it.
sources() {
  local name="$1"
  local filter="${2:-.}"
  jq -n --arg amd64 "$amd64_sha" --arg arm64 "$arm64_sha" --arg base "$downloads" '{
    "aarch64-linux": {sha256: $arm64, url: "\($base)/aws-emulator_1.0.1325-1_arm64.deb", version: "1.0.1325"},
    "x86_64-linux": {sha256: $amd64, url: "\($base)/aws-emulator_1.0.1325-1_amd64.deb", version: "1.0.1325"}
  }' | jq "$filter" >"$work/$name.json"
}

# Runs the script and compares its output with the expected one.
expect_output() {
  local name="$1"
  local release="$2"
  local expected="$3"
  local actual
  actual="$("$script" "$work/$name.json" "$release")"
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

# Runs the script and expects it to refuse.
expect_refusal() {
  local name="$1"
  local release="$2"
  if "$script" "$work/$name.json" "$release" >/dev/null 2>&1; then
    echo "FAIL: $name: expected a refusal"
    failures=$((failures + 1))
  else
    echo "ok: $name refused"
  fi
}

sources "both architectures"
expect_output "both architectures" 1.0.1325 "{
  \"release\": \"1.0.1325\",
  \"sha256\": {
    \"amd64\": \"$amd64_sha\",
    \"arm64\": \"$arm64_sha\"
  }
}"

sources "another release pinned"
expect_refusal "another release pinned" 1.0.1392

sources "one architecture missing" 'del(."aarch64-linux")'
expect_refusal "one architecture missing" 1.0.1325

sources "an architecture at another release" '."aarch64-linux".version = "1.0.1324"'
expect_refusal "an architecture at another release" 1.0.1325

sources "a package from elsewhere" '."x86_64-linux".url = "https://example.com/aws-emulator.deb"'
expect_refusal "a package from elsewhere" 1.0.1325

sources "a package for the other architecture" '."x86_64-linux".url = ."aarch64-linux".url'
expect_refusal "a package for the other architecture" 1.0.1325

sources "a SHA-256 that isn't one" '."x86_64-linux".sha256 = "abc"'
expect_refusal "a SHA-256 that isn't one" 1.0.1325

sources "a release that isn't one"
expect_refusal "a release that isn't one" latest

if [ "$failures" -ne 0 ]; then
  echo "$failures failed"
  exit 1
fi
