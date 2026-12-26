#!/usr/bin/env bash
# Print src/engine/container/release.json for a release, from aws-emulator-nix's
# sources.json (the aws-emulator flake input's): the release, and the SHA-256 of
# AWS's .deb for each architecture, which the container image checks its
# download against. ship-catalog.sh writes it whenever the shipped catalog
# moves, so the image runs the release whose catalog the app ships.
#
# It refuses a sources.json that doesn't pin both architectures at the release,
# from AWS's own download URL, by a SHA-256. `just test-ci` tests it
# (container-release.test.sh).
# Usage: container-release.sh <sources.json> <release>
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: container-release.sh <sources.json> <release>" >&2
  exit 2
fi
sources="$1"
release="$2"

if [[ ! "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "container-release: $release isn't a release like 1.0.1325" >&2
  exit 1
fi

amd64_sha=""
arm64_sha=""

for system in x86_64-linux aarch64-linux; do
  # The image's architecture name (Docker's TARGETARCH) for the Nix system.
  case "$system" in
    x86_64-linux) arch=amd64 ;;
    aarch64-linux) arch=arm64 ;;
  esac
  version="$(jq -r --arg s "$system" '.[$s].version // ""' "$sources")"
  url="$(jq -r --arg s "$system" '.[$s].url // ""' "$sources")"
  sha="$(jq -r --arg s "$system" '.[$s].sha256 // ""' "$sources")"
  if [ "$version" != "$release" ]; then
    echo "container-release: $sources pins $system at '$version', not $release" >&2
    exit 1
  fi
  expected="https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS/aws-emulator_${release}-1_${arch}.deb"
  if [ "$url" != "$expected" ]; then
    echo "container-release: $system's package is '$url', not $expected" >&2
    exit 1
  fi
  if [[ ! "$sha" =~ ^[0-9a-f]{64}$ ]]; then
    echo "container-release: $system's SHA-256 is '$sha'" >&2
    exit 1
  fi
  if [ "$arch" = amd64 ]; then
    amd64_sha="$sha"
  else
    arm64_sha="$sha"
  fi
done

jq -n --indent 2 --arg release "$release" --arg amd64 "$amd64_sha" --arg arm64 "$arm64_sha" \
  '{release: $release, sha256: {amd64: $amd64, arm64: $arm64}}'
