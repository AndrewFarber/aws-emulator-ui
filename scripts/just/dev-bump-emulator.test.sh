#!/usr/bin/env bash
# Tests scripts/just/dev-bump-emulator.sh where it needs no AWS download: which
# release it picks from the published catalogs, and its refusals before it
# downloads anything. A stand-in gh applies the script's --jq filter to
# FAKE_RELEASES, this repository's releases. (Moving for real downloads AWS's
# packages; `just dev-bump-emulator` does that.) `just test-ci` runs it.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/dev-bump-emulator.sh"
pinned="$(jq -r .release "$(dirname "$0")/../../src/engine/container/release.json")"
IFS=. read -r major minor patch <<<"$pinned"
older="$major.$minor.$((patch - 1))"
next="$major.$minor.$((patch + 1))"
later="$major.$minor.$((patch + 2))"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# A stand-in gh: listing owner/app's releases applies the --jq filter to
# FAKE_RELEASES. Any other call (none should come) fails.
mkdir "$work/bin"
cat >"$work/bin/gh" <<'STANDIN'
#!/usr/bin/env bash
if [ "$*" != "api --paginate repos/owner/app/releases?per_page=100 --jq $5" ]; then
  echo "stand-in gh: unexpected call: $*" >&2
  exit 1
fi
jq -r "$5" <<<"$FAKE_RELEASES"
STANDIN
chmod +x "$work/bin/gh"
export PATH="$work/bin:$PATH"
export GITHUB_REPOSITORY=owner/app

failures=0

# Runs the script with the releases and arguments, and checks whether it
# succeeded and what it said.
expect() {
  local name="$1" outcome="$2" message="$3" releases="$4"
  shift 4
  local out status=0
  out="$(FAKE_RELEASES="$releases" "$script" "$@" 2>&1)" || status=$?
  if [ "$outcome" = success ] && [ "$status" -ne 0 ]; then
    echo "FAIL: $name: it failed: $out"
    failures=$((failures + 1))
  elif [ "$outcome" = refusal ] && [ "$status" -eq 0 ]; then
    echo "FAIL: $name: it succeeded: $out"
    failures=$((failures + 1))
  elif ! grep -qF -- "$message" <<<"$out"; then
    echo "FAIL: $name: expected '$message', got: $out"
    failures=$((failures + 1))
  else
    echo "ok: $name"
  fi
}

# Releases as GitHub lists them: each a tag and whether it's a draft.
releases() {
  local entries=()
  local tag draft
  while [ $# -gt 0 ]; do
    tag="$1" draft="$2"
    shift 2
    entries+=("$(jq -cn --arg tag "$tag" --argjson draft "$draft" '{tag_name: $tag, draft: $draft}')")
  done
  printf '%s\n' "${entries[@]}" | jq -cs .
}

with_pinned_newest="$(releases "catalog-$older" false "catalog-$pinned" false \
  "app-1.0.9-emulator-$pinned" false "catalog-$next" true)"

expect "the newest published catalog: the app's already, a newer draft aside" \
  success "on $pinned already" "$with_pinned_newest"
expect "the release given, the app's already" \
  success "on $pinned already" "$with_pinned_newest" "$pinned"
expect "a release without a published catalog" \
  refusal "no catalog is published for $later" "$with_pinned_newest" "$later"
expect "a release whose catalog is only a draft" \
  refusal "no catalog is published for $next" "$with_pinned_newest" "$next"
expect "an older release" \
  refusal "refusing to move from $pinned to the older $older" "$with_pinned_newest" "$older"
expect "no published catalog at all" \
  refusal "has no published catalog yet" "$(releases "app-1.0.9-emulator-$pinned" false)"
expect "not a release" \
  refusal "isn't a release like" "$with_pinned_newest" "1.0"

if [ "$failures" -ne 0 ]; then
  echo "$failures failed"
  exit 1
fi
