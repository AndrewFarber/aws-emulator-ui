#!/usr/bin/env bash
# Tests scripts/app-release-notes.sh: the notes name the version, the release,
# the commit, and each package's download, verification and install from the
# release's own tag and repository. `just test-ci` runs it.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/app-release-notes.sh"

failures=0

notes="$("$script" 1.2.3 1.0.1325 app-1.2.3-emulator-1.0.1325 abc123 owner/repo)"

# Checks the notes hold the line.
expect_line() {
  local name="$1" line="$2"
  if grep -qxF -- "$line" <<<"$notes"; then
    echo "ok: $name"
  else
    echo "FAIL: $name: no line '$line' in"
    echo "$notes"
    failures=$((failures + 1))
  fi
}

# Checks the notes hold the text somewhere.
expect_text() {
  local name="$1" text="$2"
  if grep -qF -- "$text" <<<"$notes"; then
    echo "ok: $name"
  else
    echo "FAIL: $name: no '$text' in"
    echo "$notes"
    failures=$((failures + 1))
  fi
}

expect_line "the version and the release" \
  "AWS Emulator UI 1.2.3, shipping the catalog of AWS Emulator 1.0.1325."
expect_line "the .deb's download, from the release's tag" \
  "curl -LO https://github.com/owner/repo/releases/download/app-1.2.3-emulator-1.0.1325/aws-emulator-ui_amd64.deb"
expect_line "its attestation, in the release's repository" \
  "gh attestation verify aws-emulator-ui_amd64.deb -R owner/repo  # optional"
expect_line "its install" "sudo apt install ./aws-emulator-ui_amd64.deb"
expect_text "the commit" "Built from abc123."
for package in aws-emulator-ui_macos_arm64.dmg aws-emulator-ui_macos_x64.dmg \
  aws-emulator-ui_windows_x64.exe aws-emulator-ui_windows_arm64.exe; do
  expect_text "names $package" "\`$package\`"
done

if "$script" 1.2.3 1.0.1325 >/dev/null 2>&1; then
  echo "FAIL: too few arguments: it printed notes"
  failures=$((failures + 1))
else
  echo "ok: too few arguments: it fails"
fi

if [ "$failures" -gt 0 ]; then
  echo "$failures failed" >&2
  exit 1
fi
