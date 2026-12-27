#!/usr/bin/env bash
# Print, as a JSON array, every AWS Emulator release whose catalog the
# publish-catalog workflow publishes next: [{"release": "1.0.1358", "tag":
# "catalog-1.0.1358"}, …], oldest first. Those are the release
# src/engine/container/release.json names and every newer LTS release in AWS's
# versions.json, less those with a published catalog (the GitHub release <tag>
# of this repository). So a new LTS release's catalog is published before
# `just emulator-release` moves the app to it, and an instance of a newer
# release can download its own (ontology rule 13).
#
# A published catalog is never listed again, so a change to the extractor
# reaches only releases published after it (catalogTag in
# src/engine/src/catalog/catalog.ts). A draft release (one whose upload failed
# partway) doesn't count as published: the workflow deletes it and publishes
# again.
#
# It reads AWS's versions.json (EMULATOR_VERSIONS_URL, for tests) and this
# repository's releases through gh, so it needs GH_TOKEN (or gh's login).
# Usage: catalog-releases.sh [repository], this one's ($GITHUB_REPOSITORY) by default.
set -euo pipefail

repo="${1:-${GITHUB_REPOSITORY:?catalog-releases: give the repository, or set GITHUB_REPOSITORY}}"
versions_url="${EMULATOR_VERSIONS_URL:-https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS/versions.json}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

pinned="$(jq -r .release "$root/src/engine/container/release.json")"
if [[ ! "$pinned" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "catalog-releases: src/engine/container/release.json names no release ($pinned)" >&2
  exit 1
fi

# AWS's LTS versions have four parts and end in .1; the release is the first three.
lts="$(curl -fsSL "$versions_url" | jq -r '
  .versions[]
  | select(.productId == "aws-emulator" and .releaseStream == "LTS")
  | .version
  | select(type == "string" and test("^[0-9]+(\\.[0-9]+){2}\\.1$"))
  | sub("\\.1$"; "")
')"

# The pinned release and every newer LTS one, oldest first, each once.
releases="$(printf '%s\n' "$pinned" "$lts" | grep -v '^$' | sort -uV |
  awk -v pinned="$pinned" 'found || $0 == pinned { found = 1; print }')"

# The tags of the catalogs published already; drafts aren't.
published="$(gh api --paginate "repos/$repo/releases?per_page=100" \
  --jq '.[] | select(.draft | not) | .tag_name')"

entries=()
while read -r release; do
  tag="catalog-$release"
  if printf '%s\n' "$published" | grep -qxF "$tag"; then
    continue
  fi
  entries+=("$(jq -cn --arg release "$release" --arg tag "$tag" '{release: $release, tag: $tag}')")
done <<<"$releases"

if [ ${#entries[@]} -eq 0 ]; then
  echo "[]"
else
  printf '%s\n' "${entries[@]}" | jq -cs .
fi
