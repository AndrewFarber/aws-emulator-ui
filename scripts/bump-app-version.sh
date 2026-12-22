#!/usr/bin/env bash
# Set the app's version: src/desktop/package.json, which the Nix build, the
# .debs and Electron read, and the two places src/desktop/package-lock.json
# repeats it. The publish-app workflow's weekly run uses it.
# Usage: bump-app-version.sh <version>
set -euo pipefail

version="${1:?bump-app-version: give the version, like 1.2.3}"
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "bump-app-version: $version isn't a version like 1.2.3" >&2
  exit 1
fi

cd "$(dirname "${BASH_SOURCE[0]}")/../src/desktop"

# Writes the file through jq's filter, keeping npm's two-space layout.
rewrite() {
  local file="$1"
  local filter="$2"
  jq --indent 2 --arg version "$version" "$filter" "$file" >"$file.new"
  mv "$file.new" "$file"
}

# The filters' $version is jq's (--arg), not the shell's.
# shellcheck disable=SC2016
rewrite package.json '.version = $version'
# shellcheck disable=SC2016
rewrite package-lock.json '.version = $version | .packages[""].version = $version'
