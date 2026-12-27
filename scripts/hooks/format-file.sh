#!/usr/bin/env bash
# Claude Code PostToolUse hook: format, then lint, the one file Claude just wrote.
#
# Reads the hook's JSON from stdin. Formatting never blocks. A lint failure exits
# 2, which shows the linter's output to Claude so it fixes the file right away.
# TypeScript is type-checked by `just verify`, since tsc works
# on whole projects, not single files.
set -euo pipefail

# Keep direnv quiet; its log would clutter the output Claude sees.
export DIRENV_LOG_FORMAT=""

root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}"
config="$root/.config"

file="$(jq -r '.tool_input.file_path // .tool_response.filePath // empty')"
if [[ -z "$file" || ! -f "$file" ]]; then
  exit 0
fi

# Only files inside this repository.
case "$file" in
  "$root"/*) ;;
  *) exit 0 ;;
esac
relative="${file#"$root"/}"

# Run a tool from the Nix dev shell, even if Claude Code started outside it.
dev() {
  direnv exec "$root" "$@"
}

# Run a linter; on failure, show its output to Claude and exit 2.
lint() {
  local output
  if ! output="$(dev "$@" 2>&1)"; then
    echo "Lint failed for $relative:" >&2
    echo "$output" >&2
    exit 2
  fi
}

cd "$root"
case "$relative" in
  src/frontend/*.ts | src/frontend/*.tsx | src/frontend/*.js | src/frontend/*.jsx | src/frontend/*.json | src/frontend/*.css | \
    src/desktop/*.ts | src/desktop/*.mjs | src/desktop/*.json | \
    src/engine/*.ts | src/engine/*.mjs | src/engine/*.json)
    # The package folder: src/frontend, src/desktop or src/engine.
    package="${relative%%/*}/$(cut -d/ -f2 <<<"$relative")"
    package_relative="${relative#"$package"/}"
    cd "$root/$package"
    # Relative config path on purpose; see the justfile's biome_config.
    dev biome check --config-path ../../.config/biome.json --linter-enabled=false --write "$package_relative"
    lint biome lint --config-path ../../.config/biome.json "$package_relative"
    ;;
  test/cdk-deployment/*.ts | .claude/skills/custom-console/scripts/*.ts)
    # Checked with the engine, as the justfile's engine_extra is.
    cd "$root/src/engine"
    dev biome check --config-path ../../.config/biome.json --linter-enabled=false --write "$file"
    lint biome lint --config-path ../../.config/biome.json "$file"
    ;;
  .github/workflows/*.yml)
    lint actionlint "$file"
    lint zizmor --offline --config "$config/zizmor.yml" "$file"
    ;;
  .github/dependabot.yml)
    lint zizmor --offline --config "$config/zizmor.yml" "$file"
    ;;
  *.nix)
    dev nixfmt "$file"
    lint statix check "$file"
    lint deadnix --fail "$file"
    ;;
  *.py)
    dev ruff format --config "$config/ruff.toml" "$file"
    dev ruff check --config "$config/ruff.toml" --select I --fix "$file"
    lint ruff check --config "$config/ruff.toml" "$file"
    ;;
  *.sh)
    dev shfmt -w "$file"
    lint shellcheck "$file"
    ;;
  *.toml)
    RUST_LOG=warn dev taplo fmt "$file"
    ;;
  justfile)
    dev just --unstable --fmt
    ;;
esac
