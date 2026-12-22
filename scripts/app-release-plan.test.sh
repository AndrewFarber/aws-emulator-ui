#!/usr/bin/env bash
# Tests scripts/app-release-plan.sh: what the weekly publish-app run does for
# each state of main and of the GitHub releases, on this checkout's version
# and shipped catalog, with a stand-in gh answering from FAKE_* variables.
# `just test-ci` runs it.
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
script="$scripts/app-release-plan.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# A stand-in gh: the build.yml runs that passed at the head (FAKE_GREEN, one
# run ID per line), the published release tags (FAKE_TAGS) and the commit
# every tag points at (FAKE_TAG_SHA).
mkdir "$work/bin"
cat >"$work/bin/gh" <<'EOF'
#!/usr/bin/env bash
case "$*" in
*/actions/workflows/build.yml/runs*) printf '%s' "$FAKE_GREEN" ;;
*/releases*) printf '%s' "$FAKE_TAGS" ;;
*/commits/*) echo "$FAKE_TAG_SHA" ;;
*)
  echo "stand-in gh: unexpected call: $*" >&2
  exit 1
  ;;
esac
EOF
chmod +x "$work/bin/gh"
export PATH="$work/bin:$PATH"

current="$("$scripts/app-release.sh")"
version="$(sed -n 's/^version=//p' <<<"$current")"
release="$(sed -n 's/^release=//p' <<<"$current")"
IFS=. read -r major minor patch <<<"$version"
next="$major.$minor.$((patch + 1))"

failures=0

# Runs the plan for head commit "head" and compares its action and version.
expect() {
  local name="$1"
  local action="$2"
  local expected_version="$3"
  local out
  out="$("$script" head owner/repo 2>/dev/null)"
  local expected="action=$action
version=$expected_version
release=$release
tag=app-$expected_version-emulator-$release"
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

FAKE_GREEN=$'101\n' FAKE_TAGS="" FAKE_TAG_SHA="" \
  expect "no release yet" publish "$version"

FAKE_GREEN=$'101\n' FAKE_TAGS="catalog-$release-format-1" FAKE_TAG_SHA="" \
  expect "catalog releases only" publish "$version"

FAKE_GREEN=$'101\n' FAKE_TAGS="app-$version-emulator-$release" FAKE_TAG_SHA=head \
  expect "released at the head" none "$version"

FAKE_GREEN=$'101\n' FAKE_TAGS="app-$version-emulator-$release" FAKE_TAG_SHA=older \
  expect "main moved since" bump "$next"

FAKE_GREEN=$'101\n' FAKE_TAGS="app-$version-emulator-1.0.1" FAKE_TAG_SHA=older \
  expect "released with an older emulator release" bump "$next"

FAKE_GREEN=$'101\n' FAKE_TAGS="app-$version.1-emulator-$release" FAKE_TAG_SHA=older \
  expect "another version's release only" publish "$version"

FAKE_GREEN="" FAKE_TAGS="" FAKE_TAG_SHA="" \
  expect "not green, no release" none "$version"

FAKE_GREEN="" FAKE_TAGS="app-$version-emulator-$release" FAKE_TAG_SHA=older \
  expect "not green, main moved" none "$version"

if [ "$failures" -ne 0 ]; then
  echo "$failures failed"
  exit 1
fi
