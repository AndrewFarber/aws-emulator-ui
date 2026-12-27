#!/usr/bin/env bash
# Prints the notes of the app's GitHub release, in Markdown: how to download,
# verify and install each package (the names scripts/app-packages.sh checks).
# publish-app.yml publishes them with the release. `just test-ci` tests it
# (app-release-notes.test.sh).
# Usage: app-release-notes.sh <version> <release> <tag> <commit> [repository],
# this one's ($GITHUB_REPOSITORY) by default.
set -euo pipefail

if [ $# -lt 4 ] || [ $# -gt 5 ]; then
  echo "usage: app-release-notes.sh <version> <release> <tag> <commit> [repository]" >&2
  exit 2
fi
version="$1"
release="$2"
tag="$3"
commit="$4"
repo="${5:-${GITHUB_REPOSITORY:?app-release-notes: give the repository, or set GITHUB_REPOSITORY}}"
download="https://github.com/$repo/releases/download/$tag"

cat <<EOF
AWS Emulator UI $version, shipping the catalog of AWS Emulator $release.

## Linux: Debian and Ubuntu (amd64, arm64)

It starts the \`aws-emulator\` on your PATH, any release, or runs AWS Emulator $release in Docker.

\`\`\`sh
curl -LO $download/aws-emulator-ui_amd64.deb
gh attestation verify aws-emulator-ui_amd64.deb -R $repo  # optional
sudo apt install ./aws-emulator-ui_amd64.deb
\`\`\`

## macOS and Windows (preview)

AWS ships no \`aws-emulator\` for macOS or Windows, so the app runs AWS Emulator $release in Docker: install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and start it. The first instance builds the image, which downloads about 300 MB.

- macOS: \`aws-emulator-ui_macos_arm64.dmg\` (Apple silicon) or \`aws-emulator-ui_macos_x64.dmg\` (Intel). Drag the app to Applications.
- Windows: \`aws-emulator-ui_windows_x64.exe\`, or \`aws-emulator-ui_windows_arm64.exe\` on Arm. It installs for you alone, with no admin rights, and adds a Start menu entry.

These builds aren't signed yet. On macOS, the first time, open it from **System Settings → Privacy & Security → Open Anyway** (or run \`xattr -dr com.apple.quarantine "/Applications/AWS Emulator UI.app"\`). On Windows, choose **More info → Run anyway** when SmartScreen stops the installer. Instances in Docker haven't been tried on a real Mac or Windows machine yet: please report what you find.

SHA256SUMS lists each file's SHA-256; \`gh attestation verify <file> -R $repo\` checks any of them. Built from $commit.
EOF
