#!/usr/bin/env bash
# Extract the catalog of the aws-emulator on PATH (the dev shell's, from the
# aws-emulator flake input) from that release's own source, into
# src/engine/catalogs, replacing the catalog there: AWS Emulator UI ships only the
# release the flake pins.
#
# It checks out only what the extractor (src/engine/extract) reads, at the
# release's tag: every service folder's Smithy model and top-level handlers,
# and the CloudFormation code that decides resource types. It checks the tag
# points at the commit the binary reports. Run it through `just catalog`.
#
# Usage: catalog.sh [out]. out (relative to the repo's root) is where the
# catalog goes instead: scripts/publish-catalog.sh extracts an older release
# there, for publishing, without touching the shipped catalog.
set -euo pipefail

source_repo=https://github.com/aws/aws-emulator.git
out="${1:-src/engine/catalogs}"

root="$(git rev-parse --show-toplevel)"
cd "$root"

if ! command -v aws-emulator >/dev/null; then
  echo "catalog: no aws-emulator on PATH; run it in the dev shell" >&2
  exit 1
fi
version="$(aws-emulator --version | awk '/^Version:/ {print $2}')"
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

# The tag must be the source of the binary on PATH.
binary_commit="$(aws-emulator --version | awk '/^Commit:/ {print $2}')"
if [ "$binary_commit" != "$commit" ]; then
  echo "catalog: $tag is $commit, but aws-emulator $version reports $binary_commit" >&2
  exit 1
fi

node src/engine/extract/main.ts extract "$version" "$commit" "$cache" "$out"

# Writing the shipped catalog makes other releases' source checkouts stale:
# the shipped catalog is this release's alone. Each is about 500 MB, and only
# this script writes there. Extracting elsewhere, for publishing, keeps them.
if [ $# -eq 0 ]; then
  for stale in .aws-emulator-ui/catalog/*/; do
    if [ "$stale" != "$cache/" ]; then
      echo "catalog: removing the stale checkout $stale"
      rm -rf "$stale"
    fi
  done
fi
