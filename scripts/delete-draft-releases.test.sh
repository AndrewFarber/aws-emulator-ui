#!/usr/bin/env bash
# Tests scripts/delete-draft-releases.sh: only the tag's drafts are deleted,
# never its published release or another tag's drafts, with a stand-in gh
# applying the --jq filter to FAKE_RELEASES and logging each DELETE.
# `just test-ci` runs it.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/delete-draft-releases.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# A stand-in gh: listing the releases applies the --jq filter to FAKE_RELEASES;
# a DELETE is written to FAKE_LOG.
mkdir "$work/bin"
cat >"$work/bin/gh" <<'STANDIN'
#!/usr/bin/env bash
case "$*" in
"api --paginate repos/owner/repo/releases?per_page=100 --jq "*)
  jq -r "$5" <<<"$FAKE_RELEASES"
  ;;
"api --method DELETE repos/owner/repo/releases/"*)
  echo "DELETE ${4##*/}" >>"$FAKE_LOG"
  ;;
*)
  echo "stand-in gh: unexpected call: $*" >&2
  exit 1
  ;;
esac
STANDIN
chmod +x "$work/bin/gh"
export PATH="$work/bin:$PATH"
export FAKE_LOG="$work/log"

failures=0

# Runs the script for the tag and compares the deletions it made.
expect() {
  local name="$1" tag="$2" expected="$3"
  : >"$FAKE_LOG"
  "$script" "$tag" owner/repo >/dev/null
  local got
  got="$(cat "$FAKE_LOG")"
  if [ "$got" = "$expected" ]; then
    echo "ok: $name"
  else
    echo "FAIL: $name: expected '$expected', got '$got'"
    failures=$((failures + 1))
  fi
}

export FAKE_RELEASES='[
  {"id": 1, "tag_name": "catalog-1.0.1325", "draft": true},
  {"id": 2, "tag_name": "catalog-1.0.1325", "draft": true},
  {"id": 3, "tag_name": "catalog-1.0.1325", "draft": false},
  {"id": 4, "tag_name": "catalog-1.0.1404", "draft": true}
]'

expect "the tag's drafts, not its release or another tag's" catalog-1.0.1325 "DELETE 1
DELETE 2"
expect "no draft of the tag: nothing" catalog-1.0.1500 ""

if [ "$failures" -gt 0 ]; then
  echo "$failures failed" >&2
  exit 1
fi
