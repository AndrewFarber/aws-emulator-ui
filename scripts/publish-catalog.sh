#!/usr/bin/env bash
# Extract the catalog of the AWS Emulator release aws-emulator-nix packages at
# one commit, ready for the publish-catalog workflow to attest and publish:
#
#   <out>/catalog/<release>/   catalog.json and every <service>.json.gz
#   <out>/manifest.json        the release, the catalog's format, and each of
#                              those files' SHA-256
#
# It builds that commit's aws-emulator, checks it is the release asked for,
# then runs scripts/catalog.sh with it first on PATH: so the tag's source must
# be the binary's, as for the shipped catalog. A service categories.ts doesn't
# name is listed under Other by the app (ontology rule 11).
# Run it in the dev shell. Usage: publish-catalog.sh <rev> <release> <out>
set -euo pipefail

if [ $# -ne 3 ]; then
  echo "usage: publish-catalog.sh <aws-emulator-nix commit> <release> <out>" >&2
  exit 2
fi
rev="$1"
release="$2"
out="$3"

if [[ ! "$rev" =~ ^[0-9a-f]{40}$ ]]; then
  echo "publish-catalog: $rev isn't a full commit" >&2
  exit 2
fi
if [[ ! "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "publish-catalog: $release isn't a release" >&2
  exit 2
fi

root="$(git rev-parse --show-toplevel)"
cd "$root"

package="$(nix build --no-link --print-out-paths "github:AndrewFarber/aws-emulator-nix/$rev#aws-emulator")"
built="$("$package/bin/aws-emulator" --version | awk '/^Version:/ {print $2}')"
if [ "$built" != "$release" ]; then
  echo "publish-catalog: aws-emulator-nix $rev packages $built, not $release" >&2
  exit 1
fi

rm -rf "$out"
mkdir -p "$out"
PATH="$package/bin:$PATH" scripts/catalog.sh "$out/catalog"
node src/engine/extract/main.ts manifest "$out/catalog/$release" "$out/manifest.json"
echo "publish-catalog: $release is ready in $out"
