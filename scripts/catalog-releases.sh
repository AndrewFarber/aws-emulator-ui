#!/usr/bin/env bash
# Print, as a JSON array, the AWS Emulator release whose catalog the
# publish-catalog workflow publishes next: [{"release": "1.0.1407", "tag":
# "catalog-1.0.1407"}], or [] when there's none. It is the newest LTS release
# in AWS's versions.json, unless its catalog is published already (the GitHub
# release <tag> of this repository). `just dev-bump-emulator` then moves the
# app to a release with a published catalog, and an instance of the newest
# release can download its own (ontology rule 13).
#
# Only the newest: AWS's LTS stream holds nearly every build, and a catalog
# for each would be hundreds of GitHub releases a year that nobody downloads.
# An instance of a release without one uses the newest catalog the app has,
# assumed (ontology rule 4), and its download says none is published
# (CatalogNotPublished).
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

# AWS's LTS versions have four parts and end in .1; the release is the first three.
newest="$(curl -fsSL "$versions_url" | jq -r '
  .versions[]
  | select(.productId == "aws-emulator" and .releaseStream == "LTS")
  | .version
  | select(type == "string" and test("^[0-9]+(\\.[0-9]+){2}\\.1$"))
  | sub("\\.1$"; "")
' | sort -V | tail -n 1)"
if [ -z "$newest" ]; then
  echo "catalog-releases: AWS's versions.json lists no LTS release" >&2
  exit 1
fi
tag="catalog-$newest"

# The tags of the catalogs published already; drafts aren't.
published="$(gh api --paginate "repos/$repo/releases?per_page=100" \
  --jq '.[] | select(.draft | not) | .tag_name')"

if printf '%s\n' "$published" | grep -qxF "$tag"; then
  echo "[]"
else
  jq -cn --arg release "$newest" --arg tag "$tag" '[{release: $release, tag: $tag}]'
fi
