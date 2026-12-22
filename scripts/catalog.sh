#!/usr/bin/env bash
# Extract the catalog of the aws-emulator on PATH (the dev shell's, from the
# aws-emulator flake input) from that release's own source, into
# .aws-emulator-ui/extracted, replacing the catalog there: `just catalog`, to
# try an extractor change. The app ships a published catalog instead
# (src/engine/shipped-catalog.json), which only publish-catalog.yml makes.
#
# It checks out only what the extractor (src/engine/extract) reads, at the
# release's tag: every service folder's Smithy model and top-level handlers,
# and the CloudFormation code that decides resource types. It checks the tag
# points at the commit the binary reports.
#
# Usage: catalog.sh [out]. out (relative to the repo's root) is where the
# catalog goes instead: scripts/publish-catalog.sh extracts each release
# there, for publishing.
set -euo pipefail

source_repo=https://github.com/aws/aws-emulator.git
out="${1:-.aws-emulator-ui/extracted}"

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

# Trying the extractor on the dev shell's release makes other releases' source
# checkouts stale. Each is about 500 MB, and only this script writes there.
# Extracting elsewhere, for publishing, keeps them.
if [ $# -eq 0 ]; then
  for stale in .aws-emulator-ui/catalog/*/; do
    if [ "$stale" != "$cache/" ]; then
      echo "catalog: removing the stale checkout $stale"
      rm -rf "$stale"
    fi
  done
fi
