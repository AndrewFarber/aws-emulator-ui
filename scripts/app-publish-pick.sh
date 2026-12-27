#!/usr/bin/env bash
# Decide what the publish-app workflow's weekly run publishes, and print it as
# lines for $GITHUB_OUTPUT:
#
#   action=none      no build.yml run on main in the last 7 days made packages,
#                    or the newest one's tag is published already
#   action=publish   publish that run's packages, with:
#   run=             the build.yml run's ID (its packages-* artifacts)
#   version=, release=, tag=, commit=   from its build-info artifact
#
# A run made packages when its build-info artifact exists: build.yml's record
# job uploads it only once every package was built and launched, so a run
# whose nix-build alone failed still counts. A tag is published when a GitHub
# release (not a draft) has it.
#
# It reads the GitHub API through gh, so it needs GH_TOKEN (or gh's login).
# `just test-ci` tests it (app-publish-pick.test.sh, with a stand-in gh).
# Usage: app-publish-pick.sh [repository], this one's ($GITHUB_REPOSITORY) by default.
set -euo pipefail

repo="${1:-${GITHUB_REPOSITORY:?app-publish-pick: give the repository, or set GITHUB_REPOSITORY}}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

since="$(date -u -d '7 days ago' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v-7d +%Y-%m-%dT%H:%M:%SZ)"

# build.yml's runs on main since then, newest first.
runs="$(gh api "repos/$repo/actions/workflows/build.yml/runs?branch=main&created=>=$since&per_page=100" \
  --jq '.workflow_runs[].id')"

run=""
for id in $runs; do
  has_info="$(gh api "repos/$repo/actions/runs/$id/artifacts" \
    --jq '[.artifacts[] | select(.name == "build-info" and (.expired | not))] | length')"
  if [ "$has_info" -gt 0 ]; then
    run="$id"
    break
  fi
done
if [ -z "$run" ]; then
  echo "app-publish-pick: no build.yml run on main since $since made packages" >&2
  echo "action=none"
  exit 0
fi

gh run download "$run" --repo "$repo" --name build-info --dir "$work"
info="$work/build-info.json"
tag="$(jq -r .tag "$info")"

published="$(gh api --paginate "repos/$repo/releases?per_page=100" \
  --jq '.[] | select(.draft | not) | .tag_name')"
if printf '%s\n' "$published" | grep -qxF "$tag"; then
  echo "app-publish-pick: $tag, from run $run, is published already" >&2
  echo "action=none"
  exit 0
fi

echo "action=publish"
echo "run=$run"
jq -r '"version=\(.version)", "release=\(.release)", "tag=\(.tag)", "commit=\(.commit)"' "$info"
