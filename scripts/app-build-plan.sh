#!/usr/bin/env bash
# Decide what the build workflow's nightly run does with main's head, and print
# it as lines for $GITHUB_OUTPUT:
#
#   action=none    main's version was built at the head already
#   action=build   build the head as it is: its version was never built (the
#                  first run, a version bumped by hand, or a run that failed
#                  before its end)
#   action=bump    main moved since its version was built: bump the patch
#                  number, then build
#   version=       the version built (after the bump, for bump)
#
# A version was built when the tag app-<version>-emulator-<any release>
# exists: build.yml's last job pushes it at the commit it built, once every
# package was built and launched, and publish-app.yml publishes the GitHub
# release on that tag.
#
# It reads the tags through gh, so it needs GH_TOKEN (or gh's login).
# `just test-ci` tests it (app-build-plan.test.sh, with a stand-in gh).
# Usage: app-build-plan.sh <head commit> [repository], this one's
# ($GITHUB_REPOSITORY) by default.
set -euo pipefail

head="${1:?app-build-plan: give the head commit}"
repo="${2:-${GITHUB_REPOSITORY:?app-build-plan: give the repository, or set GITHUB_REPOSITORY}}"
scripts="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

current="$("$scripts/app-release.sh")"
version="$(sed -n 's/^version=//p' <<<"$current")"

# Prints the result and stops.
decide() {
  echo "action=$1"
  echo "version=$2"
  exit 0
}

# The commit this version's tag points at, whichever release it was built with.
built="$(gh api "repos/$repo/git/matching-refs/tags/app-$version-emulator-" \
  --jq '.[0].object.sha // ""')"
if [ -z "$built" ]; then
  decide build "$version"
fi
if [ "$built" = "$head" ]; then
  echo "app-build-plan: $version was built at main's head already" >&2
  decide none "$version"
fi

IFS=. read -r major minor patch <<<"$version"
decide bump "$major.$minor.$((patch + 1))"
