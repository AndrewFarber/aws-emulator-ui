#!/usr/bin/env bash
# Point the app at the published catalog of the aws-emulator on PATH (the dev
# shell's, from the aws-emulator flake input): download the manifest of the
# GitHub release catalog-<release>, check its attestation was made by
# publish-catalog.yml on main, and write it as src/engine/shipped-catalog.json.
# The Nix build (nix/catalog.nix) and `just fetch-catalog` then fetch every file
# it names by its SHA-256. It also writes src/engine/container/release.json
# (container-release.sh), so container instances run the same release.
# publish-app.yml runs it before every release of the
# app; a published catalog never changes, so the same release writes the same
# manifest.
#
# It needs gh (GH_TOKEN, or gh's login) and fails when the release has no
# published catalog yet: publish-catalog.yml publishes one daily for every
# release aws-emulator-nix packages. Usage: ship-catalog.sh [repository], this
# one's ($GITHUB_REPOSITORY, or AndrewFarber/aws-emulator-ui) by default.
set -euo pipefail

repo="${1:-${GITHUB_REPOSITORY:-AndrewFarber/aws-emulator-ui}}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if ! command -v aws-emulator >/dev/null; then
  echo "ship-catalog: no aws-emulator on PATH; run it in the dev shell" >&2
  exit 1
fi
release="$(aws-emulator --version | awk '/^Version:/ {print $2}')"
if [[ ! "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "ship-catalog: aws-emulator --version names no release ($release)" >&2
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

# Only the fields the build reads, in a stable order, for readable diffs.
jq --indent 2 '{release, files}' "$work/manifest.json" >"$root/src/engine/shipped-catalog.json"
echo "ship-catalog: the app ships the catalog of AWS Emulator $release"

# The image a container instance runs moves with it: the same release, by the
# SHA-256 aws-emulator-nix pins for AWS's package (the flake input that gave
# the dev shell its aws-emulator).
emulator_nix="$(nix flake archive --json "$root" | jq -r '.inputs["aws-emulator"].path')"
"$root/scripts/container-release.sh" "$emulator_nix/sources.json" "$release" \
  >"$root/src/engine/container/release.json"
echo "ship-catalog: container instances run AWS Emulator $release"
