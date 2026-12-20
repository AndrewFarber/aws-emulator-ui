#!/usr/bin/env bash
# Extract the catalog of an AWS Emulator release from that release's own
# source, into src/engine/catalogs: the release of the aws-emulator on PATH
# (the dev shell's, from the aws-emulator flake input), or a release given
# as the first argument, to keep a catalog for people on another release.
#
# It checks out only what the extractor (src/engine/extract) reads, at the
# release's tag: every service folder's Smithy model and top-level handlers,
# and the CloudFormation code that decides resource types. It checks the tag
# points at the commit the binary reports. Run it through `just catalog`.
set -euo pipefail

source_repo=https://github.com/aws/aws-emulator.git
out=src/engine/catalogs

root="$(git rev-parse --show-toplevel)"
cd "$root"

if [ $# -gt 0 ] && [ -n "$1" ]; then
  version="$1"
elif command -v aws-emulator >/dev/null; then
  version="$(aws-emulator --version | awk '/^Version:/ {print $2}')"
else
  echo "catalog: no aws-emulator on PATH; name a release: just catalog 1.0.1325" >&2
  exit 1
fi
tag="v$version"
cache=".slipwork/catalog/$version"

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

# When the binary on PATH is this release, the tag must be its source.
report="$(aws-emulator --version 2>/dev/null || true)"
binary_version="$(awk '/^Version:/ {print $2}' <<<"$report")"
binary_commit="$(awk '/^Commit:/ {print $2}' <<<"$report")"
if [ "$binary_version" = "$version" ]; then
  if [ "$binary_commit" != "$commit" ]; then
    echo "catalog: $tag is $commit, but aws-emulator $version reports $binary_commit" >&2
    exit 1
  fi
else
  echo "catalog: aws-emulator on PATH isn't $version; not checking $tag against a binary" >&2
fi

node src/engine/extract/main.ts extract "$version" "$commit" "$cache" "$out"
