#!/usr/bin/env bash
# Print what the app's GitHub release of this checkout is called, as lines
# for $GITHUB_OUTPUT:
#
#   version=0.0.1                      the app's version (src/desktop/package.json)
#   release=1.0.1325                   the AWS Emulator release whose catalog it ships
#   tag=app-0.0.1-emulator-1.0.1325
#
# The publish-app workflow publishes the .debs under that tag when it has no
# published GitHub release yet, so a new one follows a new shipped release or
# a bump of the version. `just test-ci` tests it (app-release.test.sh).
# Usage: app-release.sh [root], this repository's by default.
set -euo pipefail

root="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"

version="$(jq -r .version "$root/src/desktop/package.json")"
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "app-release: src/desktop/package.json has no version like 1.2.3 ($version)" >&2
  exit 1
fi

# The app ships exactly one release's catalog (a test keeps it so).
releases=()
for dir in "$root"/src/engine/catalogs/*/; do
  [ -d "$dir" ] || continue
  releases+=("$(basename "$dir")")
done
if [ ${#releases[@]} -ne 1 ]; then
  echo "app-release: src/engine/catalogs holds ${#releases[@]} releases, not one" >&2
  exit 1
fi
release="${releases[0]}"
if [[ ! "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "app-release: src/engine/catalogs/$release isn't a release like 1.0.1325" >&2
  exit 1
fi

echo "version=$version"
echo "release=$release"
echo "tag=app-$version-emulator-$release"
