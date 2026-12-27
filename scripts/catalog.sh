#!/usr/bin/env bash
# Extract an AWS Emulator release's catalog from that release's own source
# (AWS's repository, at the tag v<release>) into .aws-emulator-ui/extracted,
# replacing the catalog there: `just dev-extract-catalog`, to try an extractor change, on
# the release src/engine/container/release.json names. The app ships a
# published catalog instead (src/engine/shipped-catalog.json), which only
# publish-catalog.yml makes.
#
# It checks out only what the extractor (src/engine/extract) reads, at the
# release's tag: every service folder's Smithy model and top-level handlers,
# and the CloudFormation code that decides resource types. It needs only git
# and Node: no aws-emulator.
#
# Usage: catalog.sh [out] [release]. out (relative to the repo's root) is where
# the catalog goes instead, and release the one extracted:
# scripts/publish-catalog.sh extracts each release there, for publishing.
set -euo pipefail

source_repo=https://github.com/aws/aws-emulator.git
out="${1:-.aws-emulator-ui/extracted}"

root="$(git rev-parse --show-toplevel)"
cd "$root"

version="${2:-$(jq -r .release src/engine/container/release.json)}"
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "catalog: $version isn't a release like 1.0.1325" >&2
  exit 1
fi
tag="v$version"
cache=".aws-emulator-ui/catalog/$version"

if [ ! -d "$cache/.git" ]; then
  echo "catalog: fetching $tag of aws-emulator (only what the extractor reads)"
  rm -rf "$cache"
  git clone --quiet --depth 1 --branch "$tag" --filter=blob:none --no-checkout "$source_repo" "$cache" 2>/dev/null
fi
# Set every time, so a cache from before the extractor read more catches up.
paths=()
while IFS= read -r path; do
  paths+=("$path")
done < <(node src/engine/extract/main.ts paths)
git -C "$cache" sparse-checkout set --no-cone "${paths[@]}"
git -C "$cache" checkout --quiet
commit="$(git -C "$cache" rev-parse HEAD)"

node src/engine/extract/main.ts extract "$version" "$commit" "$cache" "$out"

# Trying the extractor (into the default folder) makes other releases' source
# checkouts stale. Each is about 500 MB, and only this script writes there.
# Extracting elsewhere, for publishing, keeps them.
if [ "$out" = .aws-emulator-ui/extracted ]; then
  for stale in .aws-emulator-ui/catalog/*/; do
    if [ "$stale" != "$cache/" ]; then
      echo "catalog: removing the stale checkout $stale"
      rm -rf "$stale"
    fi
  done
fi
