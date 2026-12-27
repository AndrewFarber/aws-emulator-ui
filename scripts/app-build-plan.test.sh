#!/usr/bin/env bash
# Tests scripts/app-build-plan.sh: what the nightly build run does for each
# state of main and of the app's tags, on this checkout's version, with a
# stand-in gh answering from FAKE_TAG_SHA (the commit this version's tag points
# at, empty when it has none). `just test-ci` runs it.
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
script="$scripts/app-build-plan.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mkdir "$work/bin"
cat >"$work/bin/gh" <<'STANDIN'
#!/usr/bin/env bash
case "$*" in
*/git/matching-refs/tags/app-*) echo "$FAKE_TAG_SHA" ;;
*)
  echo "stand-in gh: unexpected call: $*" >&2
  exit 1
  ;;
esac
STANDIN
chmod +x "$work/bin/gh"
export PATH="$work/bin:$PATH"

version="$(sed -n 's/^version=//p' <<<"$("$scripts/app-release.sh")")"
IFS=. read -r major minor patch <<<"$version"
next="$major.$minor.$((patch + 1))"

failures=0

# Runs the plan for head commit "head" and compares its action and version.
expect() {
  local name="$1" action="$2" expected_version="$3"
  local out
  out="$("$script" head owner/repo 2>/dev/null)"
  local expected="action=$action
version=$expected_version"
  if [ "$out" = "$expected" ]; then
    echo "ok: $name: $action"
  else
    echo "FAIL: $name: expected"
    echo "$expected"
    echo "got"
    echo "$out"
    failures=$((failures + 1))
  fi
}

FAKE_TAG_SHA="" expect "never built" build "$version"
FAKE_TAG_SHA="head" expect "built at the head" none "$version"
FAKE_TAG_SHA="older" expect "main moved since" bump "$next"

if [ "$failures" -ne 0 ]; then
  echo "$failures failed"
  exit 1
fi
