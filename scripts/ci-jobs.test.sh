#!/usr/bin/env bash
# Tests scripts/ci-jobs.sh: which of build.yml's jobs run for each kind of run
# and each kind of change. Runs it in a throwaway Git repository, with a stand-in
# gh that answers the nightly run's lookup. `just test-ci` runs it.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/ci-jobs.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# A stand-in gh: prints the head commit of the last nightly run that passed.
mkdir "$work/bin"
cat >"$work/bin/gh" <<'EOF'
#!/usr/bin/env bash
echo "$FAKE_PASSED_SHA"
EOF
chmod +x "$work/bin/gh"
export PATH="$work/bin:$PATH"

repo="$work/repo"
git init --quiet "$repo"
cd "$repo"
git config user.name test
git config user.email test@example.com
git config commit.gpgsign false
git commit --quiet --allow-empty -m base
base="$(git rev-parse HEAD)"

failures=0

# Commits one file at the path, on top of base.
commit_file() {
  git checkout --quiet --detach "$base"
  mkdir -p "$(dirname "$1")"
  echo changed >"$1"
  git add "$1"
  git commit --quiet -m "change $1"
}

# Runs ci-jobs.sh with the given event and base, and compares what it decided
# with the expected "check=… package=… e2e=… deb=… platforms=…".
expect() {
  local name="$1" event="$2" lock_given="$3" base_commit="$4" want="$5"
  local output="$work/output"
  : >"$output"
  EVENT="$event" LOCK_GIVEN="$lock_given" BASE="$base_commit" GH_TOKEN=unused \
    GITHUB_REPOSITORY=owner/repo GITHUB_SHA="$(git rev-parse HEAD)" GITHUB_OUTPUT="$output" \
    "$script" >/dev/null
  local got
  got="$(tr '\n' ' ' <"$output" | sed 's/ $//')"
  if [ "$got" = "$want" ]; then
    echo "ok: $name"
  else
    echo "FAIL: $name: want '$want', got '$got'"
    failures=$((failures + 1))
  fi
}

none="check=false package=false e2e=false deb=false platforms=false"
all="check=true package=true e2e=true deb=true platforms=true"

commit_file README.md
expect "docs only: check alone" pull_request false "$base" \
  "check=true package=false e2e=false deb=false platforms=false"

commit_file src/frontend/src/app.tsx
expect "the UI: check, package and platforms" pull_request false "$base" \
  "check=true package=true e2e=false deb=false platforms=true"

commit_file src/engine/src/engine.ts
expect "the engine: check, package, e2e and platforms" push false "$base" \
  "check=true package=true e2e=true deb=false platforms=true"

commit_file examples/python-cdk/app.py
expect "the example app: check and e2e" push false "$base" \
  "check=true package=false e2e=true deb=false platforms=false"

commit_file src/desktop/forge.config.mjs
expect "Forge's config: check, package, deb and platforms" pull_request false "$base" \
  "check=true package=true e2e=false deb=true platforms=true"

commit_file src/desktop/src/main.ts
expect "the main process: check, package and platforms, no deb" pull_request false "$base" \
  "check=true package=true e2e=false deb=false platforms=true"

commit_file scripts/package-desktop.sh
expect "the macOS and Windows packaging: check and platforms" pull_request false "$base" \
  "check=true package=false e2e=false deb=false platforms=true"

commit_file scripts/fetch-electron.mjs
expect "a fetch script: check and platforms" pull_request false "$base" \
  "check=true package=false e2e=false deb=false platforms=true"

commit_file src/engine/shipped-catalog.json
expect "the shipped catalog: every job" push false "$base" "$all"

commit_file flake.lock
expect "flake.lock: every job" push false "$base" "$all"

commit_file nix/aws-emulator-ui.nix
expect "nix/: every job" pull_request false "$base" "$all"

commit_file .github/workflows/build.yml
expect "build.yml: every job" pull_request false "$base" "$all"

commit_file .github/workflows/publish-catalog.yml
expect "another workflow: check alone" pull_request false "$base" \
  "check=true package=false e2e=false deb=false platforms=false"

expect "an unknown base: every job" push false 0000000000000000000000000000000000000000 "$all"
expect "a candidate flake.lock: every job" schedule true "" "$all"
expect "run by hand: every job" workflow_dispatch false "" "$all"

FAKE_PASSED_SHA="$(git rev-parse HEAD)" expect "nightly, nothing new: no job" schedule false "" "$none"
FAKE_PASSED_SHA="$base" expect "nightly, main moved: every job" schedule false "" "$all"
FAKE_PASSED_SHA="" expect "nightly, none passed yet: every job" schedule false "" "$all"

if [ "$failures" -gt 0 ]; then
  echo "$failures failed" >&2
  exit 1
fi
