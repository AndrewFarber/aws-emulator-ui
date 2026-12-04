#!/usr/bin/env bash
# Extract the catalog of the AWS Emulator release nix/aws-emulator.json pins,
# from that release's own source, into src/engine/drivers/awsemulator/catalogs.
#
# It checks out only what the extractor reads (the catalogued services'
# folders, the CloudFormation code that decides resource types, and the open
# issues) at the release's tag, checks the tag points at
# the commit the binary reports, and counts tests from the latest release of
# the fidelity suite's manifest. Run it through `just catalog`.
set -euo pipefail

source_repo=https://github.com/aws/aws-emulator.git
suite_repo=https://github.com/aws/aws-emulator-evaluation-suite
out=src/engine/drivers/awsemulator/catalogs

root="$(git rev-parse --show-toplevel)"
cd "$root"

version="$(jq -r .version nix/aws-emulator.json)"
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
done < <(go run ./src/engine/cmd/slipwork-catalog paths)
git -C "$cache" sparse-checkout set --no-cone "${paths[@]}"
git -C "$cache" checkout --quiet
commit="$(git -C "$cache" rev-parse HEAD)"

# The tag must be the source of the binary slipwork runs.
if command -v aws-emulator >/dev/null; then
  report="$(aws-emulator --version)"
  binary_version="$(awk '/^Version:/ {print $2}' <<<"$report")"
  binary_commit="$(awk '/^Commit:/ {print $2}' <<<"$report")"
  if [ "$binary_version" != "$version" ] || [ "$binary_commit" != "$commit" ]; then
    echo "catalog: $tag is $commit, but aws-emulator reports $binary_version at $binary_commit" >&2
    exit 1
  fi
else
  echo "catalog: no aws-emulator on PATH; not checking $tag against the binary" >&2
fi

fidelity="$(git ls-remote --tags --refs --sort=-v:refname "$suite_repo" 'v*' | head -1 | sed 's|.*refs/tags/||')"
if [ -z "$fidelity" ]; then
  echo "catalog: the fidelity suite has no release" >&2
  exit 1
fi
manifest="$cache/manifest-$fidelity.jsonl"
if [ ! -s "$manifest" ]; then
  echo "catalog: fetching the fidelity manifest of $fidelity"
  curl --fail --silent --show-error --location --output "$manifest" \
    "https://raw.githubusercontent.com/aws/aws-emulator-evaluation-suite/$fidelity/manifest.jsonl"
fi

go run ./src/engine/cmd/slipwork-catalog extract \
  -version "$version" -commit "$commit" -source "$cache" \
  -manifest "$manifest" -fidelity "$fidelity" -out "$out"
