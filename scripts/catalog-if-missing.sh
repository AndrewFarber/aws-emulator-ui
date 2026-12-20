#!/usr/bin/env bash
# Extract the catalog of the aws-emulator on PATH, unless
# src/engine/catalogs already holds that release's: a flake.lock that moves
# only nixpkgs needs no new catalog. CI's update bot runs it after moving
# flake.lock.
set -euo pipefail

cd "$(dirname "$0")/.."

version="$(aws-emulator --version | awk '/^Version:/ {print $2}')"
if [ -f "src/engine/catalogs/$version/catalog.json" ]; then
  echo "catalog: $version already has a catalog"
  exit 0
fi
scripts/catalog.sh
