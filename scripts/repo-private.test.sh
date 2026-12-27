#!/usr/bin/env bash
# Tests scripts/repo-private.sh: true or false from the repository's private
# field, and a refusal of any other answer, with a stand-in gh applying the
# --jq filter to FAKE_REPO. `just test-ci` runs it.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/repo-private.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# A stand-in gh: `gh api repos/owner/repo --jq <filter>` applies the filter to
# FAKE_REPO, the repository as GitHub's API returns it.
mkdir "$work/bin"
cat >"$work/bin/gh" <<'STANDIN'
#!/usr/bin/env bash
if [ "$1 $2 $3" != "api repos/owner/repo --jq" ]; then
  echo "stand-in gh: unexpected call: $*" >&2
  exit 1
fi
jq -r "$4" <<<"$FAKE_REPO"
STANDIN
chmod +x "$work/bin/gh"
export PATH="$work/bin:$PATH"

failures=0

# Runs the script and compares its output.
expect() {
  local name="$1" expected="$2"
  local out
  out="$("$script" owner/repo)"
  if [ "$out" = "$expected" ]; then
    echo "ok: $name"
  else
    echo "FAIL: $name: expected '$expected', got '$out'"
    failures=$((failures + 1))
  fi
}

FAKE_REPO='{"private": true}' expect "a private repository" true
FAKE_REPO='{"private": false}' expect "a public repository" false

# An answer without the field (an error, a changed API) is neither.
if FAKE_REPO='{"message": "Not Found"}' "$script" owner/repo >/dev/null 2>&1; then
  echo "FAIL: no private field: it answered"
  failures=$((failures + 1))
else
  echo "ok: no private field: it fails"
fi

if [ "$failures" -gt 0 ]; then
  echo "$failures failed" >&2
  exit 1
fi
