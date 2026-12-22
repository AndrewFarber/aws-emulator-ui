#!/usr/bin/env bash
# Print what the app's GitHub release of this checkout is called, as lines
# for $GITHUB_OUTPUT:
#
#   version=0.0.1                      the app's version (src/desktop/package.json)
#   release=1.0.1325                   the AWS Emulator release whose catalog it ships
#   tag=app-0.0.1-emulator-1.0.1325
#
# The publish-app workflow names the release with it after pointing the app
# at the flake's catalog (scripts/ship-catalog.sh) and bumping the version.
# `just test-ci` tests it (app-release.test.sh).
# Usage: app-release.sh [root], this repository's by default.
set -euo pipefail

root="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"

version="$(jq -r .version "$root/src/desktop/package.json")"
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "app-release: src/desktop/package.json has no version like 1.2.3 ($version)" >&2
  exit 1
fi

# The one catalog the app ships, by the manifest naming its files.
release="$(jq -r .release "$root/src/engine/shipped-catalog.json")"
if [[ ! "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "app-release: src/engine/shipped-catalog.json names no release like 1.0.1325 ($release)" >&2
  exit 1
fi

echo "version=$version"
echo "release=$release"
echo "tag=app-$version-emulator-$release"
