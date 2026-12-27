#!/usr/bin/env bash
# Deletes every draft GitHub release of the tag: what an earlier run left when
# its uploads failed partway. publish-app.yml and publish-catalog.yml run it
# before they create the release. A published release is never touched.
#
# It reads and writes the GitHub API through gh, so it needs GH_TOKEN (or
# gh's login). `just test-ci` tests it (delete-draft-releases.test.sh, with a
# stand-in gh).
# Usage: delete-draft-releases.sh <tag> [repository], this one's
# ($GITHUB_REPOSITORY) by default.
set -euo pipefail

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo "usage: delete-draft-releases.sh <tag> [repository]" >&2
  exit 2
fi
tag="$1"
repo="${2:-${GITHUB_REPOSITORY:?delete-draft-releases: give the repository, or set GITHUB_REPOSITORY}}"

drafts="$(gh api --paginate "repos/$repo/releases?per_page=100" \
  --jq ".[] | select(.draft and .tag_name == \"$tag\") | .id")"
for id in $drafts; do
  gh api --method DELETE "repos/$repo/releases/$id"
  echo "deleted the draft release $id of $tag"
done
