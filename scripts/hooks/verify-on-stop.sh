#!/usr/bin/env bash
# Claude Code Stop hook: run `just verify` before Claude ends its turn.
#
# Skips when the working tree is clean, or unchanged since the last passing run.
# On failure it blocks the stop and hands the output to Claude to fix. If Claude
# is already continuing because of this hook, it reports the failure to the
# person instead of blocking again, so a stubborn failure can't loop forever.
set -euo pipefail

# Keep direnv quiet; its log would clutter the output Claude sees.
export DIRENV_LOG_FORMAT=""

root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}"
stamp="$root/.slipwork/verify.stamp"

already_continuing="$(jq -r '.stop_hook_active // false')"

cd "$root"

# Nothing changed since the last commit: nothing to verify.
if [[ -z "$(git status --porcelain)" ]]; then
  exit 0
fi

# A fingerprint of every change: tracked edits plus untracked files' contents.
fingerprint() {
  git diff HEAD --no-ext-diff --binary
  git ls-files -z --others --exclude-standard | xargs -0 -r sha256sum
}
current="$(fingerprint | sha256sum | cut -d' ' -f1)"

# The same changes already passed.
if [[ -f "$stamp" && "$(cat "$stamp")" == "$current" ]]; then
  exit 0
fi

if output="$(direnv exec "$root" just verify 2>&1)"; then
  mkdir -p "$(dirname "$stamp")"
  echo "$current" >"$stamp"
  exit 0
fi

summary="$(echo "$output" | tail -n 60)"

if [[ "$already_continuing" == "true" ]]; then
  jq -n --arg msg "just verify still fails after a retry. Last lines:"$'\n'"$summary" \
    '{systemMessage: $msg}'
  exit 0
fi

jq -n --arg reason "just verify failed. Fix the problems below, then finish."$'\n\n'"$summary" \
  '{decision: "block", reason: $reason}'
