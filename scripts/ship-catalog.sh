#!/usr/bin/env bash
# Point the app at the published catalog of the AWS Emulator release
# src/engine/release.json names (moved by
# scripts/just/dev-bump-emulator.sh, which runs this): download the manifest of
# the GitHub release catalog-<release>, check its attestation was made by
# publish-catalog.yml on main, and write its files' SHA-256s as
# src/engine/shipped-catalog.json (the release is release.json's alone). The
# Nix build (nix/catalog.nix), `just dev-catalog-install` and
# package-desktop.sh then fetch every file it names by its SHA-256. A published
# catalog never changes, so the same release writes the same manifest.
#
# It needs gh (GH_TOKEN, or gh's login) and fails when the release has no
# published catalog: publish-catalog.yml publishes the newest LTS release's
# nightly, and dev-bump-emulator.sh moves only to a release that has one.
# Usage: ship-catalog.sh [repository], this one's ($GITHUB_REPOSITORY, or
# AndrewFarber/aws-emulator-ui) by default.
set -euo pipefail

repo="${1:-${GITHUB_REPOSITORY:-AndrewFarber/aws-emulator-ui}}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

release="$(jq -r .release "$root/src/engine/release.json")"
if [[ ! "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "ship-catalog: src/engine/release.json names no release ($release)" >&2
  exit 1
fi
tag="catalog-$release"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

if ! gh release download "$tag" --repo "$repo" --dir "$work" \
  --pattern manifest.json --pattern manifest.sigstore.json; then
  echo "ship-catalog: $repo has no published catalog for $release ($tag) yet" >&2
  exit 1
fi

# Exactly the workflow, branch and repository the app's downloads accept
# (catalogPublisher in src/engine/src/catalog/download.ts).
gh attestation verify "$work/manifest.json" \
  --bundle "$work/manifest.sigstore.json" \
  --repo "$repo" \
  --signer-workflow "$repo/.github/workflows/publish-catalog.yml" \
  --source-ref refs/heads/main

manifest_release="$(jq -r .release "$work/manifest.json")"
if [ "$manifest_release" != "$release" ]; then
  echo "ship-catalog: $tag's manifest is $manifest_release's" >&2
  exit 1
fi

# Only the files' SHA-256s: the release is release.json's. Stable order, readable diffs.
jq --indent 2 '{files}' "$work/manifest.json" >"$root/src/engine/shipped-catalog.json"
echo "ship-catalog: the app ships the catalog of AWS Emulator $release"
