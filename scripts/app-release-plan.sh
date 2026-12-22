#!/usr/bin/env bash
# Decide what the publish-app workflow's weekly run does with main's head, and
# print it as lines for $GITHUB_OUTPUT:
#
#   action=none       nothing new, or build.yml hasn't passed at the head
#   action=publish    publish the head as it is: its version has no release yet
#   action=bump       main moved since its version's release: bump the patch
#                     number, then publish
#   version=          the version published (after the bump, for bump)
#
# The release in the tag isn't decided here: the workflow first points the app
# at the flake's catalog (scripts/ship-catalog.sh), then names the release
# (scripts/app-release.sh).
#
# A version has a release when a published (not draft) GitHub release's tag is
# app-<version>-emulator-<any release>; drafts, left by failed uploads, don't
# count. Main is green when a build.yml run at the head passed that ran every
# job: a nightly one (it runs them all whenever main moved since the last
# nightly run that passed) or one started by hand. Push runs test only what
# changed, so they don't count.
#
# It reads the GitHub API through gh, so it needs GH_TOKEN (or gh's login).
# `just test-ci` tests it (app-release-plan.test.sh, with a stand-in gh).
# Usage: app-release-plan.sh <head commit> [repository], this one's
# ($GITHUB_REPOSITORY) by default.
set -euo pipefail

head="${1:?app-release-plan: give the head commit}"
repo="${2:-${GITHUB_REPOSITORY:?app-release-plan: give the repository, or set GITHUB_REPOSITORY}}"
scripts="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

current="$("$scripts/app-release.sh")"
version="$(sed -n 's/^version=//p' <<<"$current")"

# Prints the result and stops.
decide() {
  echo "action=$1"
  echo "version=$2"
  exit 0
}

green="$(gh api "repos/$repo/actions/workflows/build.yml/runs?head_sha=$head&status=success&per_page=100" \
  --jq '.workflow_runs[] | select(.event == "schedule" or .event == "workflow_dispatch") | .id')"
if [ -z "$green" ]; then
  echo "app-release-plan: no nightly or by-hand build.yml run passed at $head" >&2
  decide none "$version"
fi

# The published tag of this version, whichever release it shipped.
tag="$(gh api --paginate "repos/$repo/releases?per_page=100" \
  --jq '.[] | select(.draft | not) | .tag_name' |
  grep -E "^app-${version//./\\.}-emulator-" | head -n 1 || true)"
if [ -z "$tag" ]; then
  decide publish "$version"
fi

released="$(gh api "repos/$repo/commits/$tag" --jq .sha)"
if [ "$released" = "$head" ]; then
  echo "app-release-plan: $tag is main's head already" >&2
  decide none "$version"
fi

IFS=. read -r major minor patch <<<"$version"
decide bump "$major.$minor.$((patch + 1))"
