#!/usr/bin/env bash
# Tests scripts/app-publish-pick.sh: what the weekly publish-app run picks for
# each state of build.yml's runs and the GitHub releases, with a stand-in gh
# answering from FAKE_* variables. `just test-ci` runs it.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/app-publish-pick.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# A stand-in gh: the run IDs (FAKE_RUNS, newest first), the runs that have a
# build-info artifact (FAKE_WITH_INFO), the published release tags
# (FAKE_TAGS), and build-info.json for every run naming FAKE_TAG.
mkdir "$work/bin"
cat >"$work/bin/gh" <<'STANDIN'
#!/usr/bin/env bash
case "$*" in
*/actions/workflows/build.yml/runs*) printf '%s\n' $FAKE_RUNS ;;
*/actions/runs/*/artifacts*)
  id="$(sed -E 's|.*/actions/runs/([0-9]+)/artifacts.*|\1|' <<<"$*")"
  if printf '%s\n' $FAKE_WITH_INFO | grep -qx "$id"; then echo 1; else echo 0; fi
  ;;
"run download"*)
  dir="$(sed -E 's|.*--dir ([^ ]+).*|\1|' <<<"$*")"
  id="$(awk '{print $3}' <<<"$*")"
  printf '{"version":"1.2.3","release":"1.0.1325","tag":"%s","commit":"c%s"}\n' "$FAKE_TAG" "$id" >"$dir/build-info.json"
  ;;
*/releases*) printf '%s' "$FAKE_TAGS" ;;
*)
  echo "stand-in gh: unexpected call: $*" >&2
  exit 1
  ;;
esac
STANDIN
chmod +x "$work/bin/gh"
export PATH="$work/bin:$PATH"

tag=app-1.2.3-emulator-1.0.1325
failures=0

# Runs the pick and compares its output.
expect() {
  local name="$1" expected="$2"
  local out
  out="$("$script" owner/repo 2>/dev/null)"
  if [ "$out" = "$expected" ]; then
    echo "ok: $name"
  else
    echo "FAIL: $name: expected"
    echo "$expected"
    echo "got"
    echo "$out"
    failures=$((failures + 1))
  fi
}

published="action=publish
run=30
version=1.2.3
release=1.0.1325
tag=$tag
commit=c30"

FAKE_RUNS="" FAKE_WITH_INFO="" FAKE_TAGS="" FAKE_TAG="$tag" \
  expect "no run this week" "action=none"

FAKE_RUNS="40 30 20" FAKE_WITH_INFO="30 20" FAKE_TAGS="catalog-1.0.1325" FAKE_TAG="$tag" \
  expect "the newest run with packages, not newer ones without" "$published"

FAKE_RUNS="40 30" FAKE_WITH_INFO="" FAKE_TAGS="" FAKE_TAG="$tag" \
  expect "no run made packages" "action=none"

FAKE_RUNS="30" FAKE_WITH_INFO="30" FAKE_TAGS="$tag" FAKE_TAG="$tag" \
  expect "its tag is published already" "action=none"

if [ "$failures" -ne 0 ]; then
  echo "$failures failed"
  exit 1
fi
