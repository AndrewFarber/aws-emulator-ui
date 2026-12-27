#!/usr/bin/env bash
# `just lint-npm-pins`: every npm dependency is pinned to an exact version
# (1.2.3 or 1.2.3-beta.4), never a range such as ^1.2.3, ~1.2.3 or 1, so a
# dependency moves only when someone bumps it.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

exact='^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$'
# The single quotes hold a jq program: \(…) is jq's, not the shell's.
# shellcheck disable=SC2016
ranged="$(
  git ls-files -z --cached --others --exclude-standard '*package.json' |
    xargs -0 -r jq -r --arg exact "$exact" '
      [.dependencies, .devDependencies, .optionalDependencies, .peerDependencies]
      | add // {} | to_entries[] | select(.value | test($exact) | not)
      | "\(input_filename): \(.key)@\(.value)"'
)"
if [[ -n "$ranged" ]]; then
  echo "Pin these npm dependencies to exact versions:" >&2
  echo "$ranged" >&2
  exit 1
fi
