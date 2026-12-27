#!/usr/bin/env bash
# Prints whether the repository is private: true or false. build.yml,
# publish-app.yml and publish-catalog.yml do nothing while it is, since
# attestations and anonymous downloads need a public repository. Any other
# answer from GitHub fails, rather than counting as either.
#
# It reads the GitHub API through gh, so it needs GH_TOKEN (or gh's login).
# `just test-ci` tests it (repo-private.test.sh, with a stand-in gh).
# Usage: repo-private.sh [repository], this one's ($GITHUB_REPOSITORY) by default.
set -euo pipefail

repo="${1:-${GITHUB_REPOSITORY:?repo-private: give the repository, or set GITHUB_REPOSITORY}}"

private="$(gh api "repos/$repo" --jq .private)"
if [ "$private" != true ] && [ "$private" != false ]; then
  echo "repo-private: GitHub says $repo's private is '$private'" >&2
  exit 1
fi
echo "$private"
