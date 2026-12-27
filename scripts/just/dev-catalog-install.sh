#!/usr/bin/env bash
# `just dev-catalog-install`: links the shipped catalog's files at
# src/engine/catalogs: the release src/engine/release.json names, each file
# src/engine/shipped-catalog.json lists, fetched from its GitHub release by
# its hash (nix/catalog.nix). Nothing to do when the link is there already: a
# published catalog never changes.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

release="$(jq -r .release src/engine/release.json)"
if [ -L src/engine/catalogs ] && [ -f "src/engine/catalogs/$release/catalog.json" ]; then
  exit 0
fi
nix build --no-warn-dirty .#catalog --out-link src/engine/catalogs
