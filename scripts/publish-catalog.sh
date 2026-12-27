#!/usr/bin/env bash
# Extract one AWS Emulator release's catalog from its source, ready for the
# publish-catalog workflow to attest and publish:
#
#   <out>/catalog/<release>/   catalog.json and every <service>.json.gz
#   <out>/manifest.json        the release, and each of those files' SHA-256
#
# It runs scripts/catalog.sh on AWS's repository at the tag v<release>. A
# service categories.ts doesn't name is listed under Other by the app
# (ontology rule 11). It needs git, jq and Node, with the engine's npm
# packages installed. Usage: publish-catalog.sh <release> <out>
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: publish-catalog.sh <release> <out>" >&2
  exit 2
fi
release="$1"
out="$2"

if [[ ! "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "publish-catalog: $release isn't a release" >&2
  exit 2
fi

root="$(git rev-parse --show-toplevel)"
cd "$root"

rm -rf "$out"
mkdir -p "$out"
scripts/catalog.sh "$out/catalog" "$release"
node src/engine/extract/main.ts manifest "$out/catalog/$release" "$out/manifest.json"
echo "publish-catalog: $release is ready in $out"
