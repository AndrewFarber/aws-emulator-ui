#!/usr/bin/env bash
# Print, as a JSON array, every AWS Emulator release aws-emulator-nix has ever
# packaged that has no published catalog in this app's catalog format yet:
# [{"rev": "<commit>", "release": "1.0.1358", "tag":
# "catalog-1.0.1358-format-1"}, …], oldest first, each release once, at the
# first aws-emulator-nix commit that packaged it. The publish-catalog workflow
# builds each one's aws-emulator from that commit and publishes its catalog as
# the GitHub release <tag> of this repository.
#
# The format is catalogFormat in src/engine/src/catalog/catalog.ts, so bumping it
# lists every release again. A draft release (one whose upload failed partway)
# doesn't count as published: the workflow deletes it and publishes again.
#
# It reads aws-emulator-nix's history of sources.json and this repository's
# releases through the GitHub API, so it needs GH_TOKEN (or gh's login).
# Usage: catalog-releases.sh [repository], this one's ($GITHUB_REPOSITORY) by default.
set -euo pipefail

nix_repo=AndrewFarber/aws-emulator-nix
repo="${1:-${GITHUB_REPOSITORY:?catalog-releases: give the repository, or set GITHUB_REPOSITORY}}"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
format="$(sed -n 's/^export const catalogFormat = \([0-9][0-9]*\)$/\1/p' "$root/src/engine/src/catalog/catalog.ts")"
if [[ ! "$format" =~ ^[0-9]+$ ]]; then
  echo "catalog-releases: no catalogFormat in src/engine/src/catalog/catalog.ts" >&2
  exit 1
fi

# Every commit that changed sources.json, oldest first.
revs="$(gh api --paginate "repos/$nix_repo/commits?path=sources.json&per_page=100" --jq '.[].sha' | tac)"

# The tags of the catalogs published already; drafts aren't.
published="$(gh api --paginate "repos/$repo/releases?per_page=100" \
  --jq '.[] | select(.draft | not) | .tag_name')"

seen=()
entries=()
for rev in $revs; do
  # Both systems pin the same release; read the x86_64-linux one.
  release="$(gh api "repos/$nix_repo/contents/sources.json?ref=$rev" --jq '.content' |
    base64 -d | jq -r '."x86_64-linux".version')"
  if [[ ! "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "catalog-releases: $nix_repo $rev pins no release ($release)" >&2
    exit 1
  fi
  if printf '%s\n' "${seen[@]}" | grep -qxF "$release"; then
    continue
  fi
  seen+=("$release")
  tag="catalog-$release-format-$format"
  if printf '%s\n' "$published" | grep -qxF "$tag"; then
    continue
  fi
  entries+=("$(jq -cn --arg rev "$rev" --arg release "$release" --arg tag "$tag" \
    '{rev: $rev, release: $release, tag: $tag}')")
done

if [ ${#entries[@]} -eq 0 ]; then
  echo "[]"
else
  printf '%s\n' "${entries[@]}" | jq -cs .
fi
