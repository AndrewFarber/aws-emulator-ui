#!/usr/bin/env bash
# `just dev-bump-emulator [release]`: moves AWS Emulator UI to the newest AWS
# Emulator release with a published catalog (the GitHub releases catalog-<release>
# publish-catalog.yml makes nightly), or to the one given, which must have one.
# It writes the release and its packages' SHA-256s to
# src/engine/release.json, the one file naming the release (the dev
# shell's aws-emulator, nix/aws-emulator.nix, which builds the flake input
# aws-emulator-nix's package at it, and the container image read it),
# then ships that release's catalog (scripts/ship-catalog.sh). Commit both in
# one pull request: check.yml then runs the tests with the new emulator and its
# catalog.
#
# Each package (amd64, arm64) is AWS's LTS .deb, downloaded with its .sig and
# kept only when the signature verifies against AWS's key (keys/aws-emulator.asc,
# fingerprint 98BC F336 A3BE 53B7 34E9 67C5 2E5B F49B D940 F624), its control
# fields name that package, version and architecture, and its binary is an
# ELF for that architecture. It refuses to move to an older release, and checks
# the catalog is published before it downloads anything. At that release
# already, it says so and changes nothing.
#
# Run it in the dev shell (gpgv, dpkg-deb, curl, jq, gh), as the recipe does.
# It reads this repository's releases through gh (GH_TOKEN, or gh's login):
# $GITHUB_REPOSITORY's, or AndrewFarber/aws-emulator-ui's by default.
# Usage: dev-bump-emulator.sh [release]
set -euo pipefail

base=https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
pin="$root/src/engine/release.json"
repo="${GITHUB_REPOSITORY:-AndrewFarber/aws-emulator-ui}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export GNUPGHOME="$work/gnupg"
mkdir -m 700 "$GNUPGHOME"

die() {
  echo "dev-bump-emulator: $*" >&2
  exit 1
}

fetch() { # url file
  curl -fsSL --proto '=https' --tlsv1.2 "$1" -o "$2" || die "could not download $1"
}

if [ $# -ge 1 ]; then
  release="$1"
  [[ "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "$release isn't a release like 1.0.1325"
fi

# The releases with a published catalog, oldest first; drafts aren't published.
published="$(gh api --paginate "repos/$repo/releases?per_page=100" \
  --jq '.[] | select(.draft | not) | .tag_name | select(startswith("catalog-")) | ltrimstr("catalog-")' |
  sort -V)" || die "could not list $repo's releases"

if [ $# -eq 0 ]; then
  release="$(tail -n 1 <<<"$published")"
  [ -n "$release" ] || die "$repo has no published catalog yet: publish-catalog.yml publishes one nightly"
fi
if ! grep -qxF "$release" <<<"$published"; then
  die "no catalog is published for $release; move to one that has one (publish-catalog.yml publishes the newest LTS release's nightly)"
fi

current="$(jq -r .release "$pin")"
if [ "$release" = "$current" ]; then
  echo "dev-bump-emulator: AWS Emulator UI is on $release already"
  exit 0
fi
if [ "$(printf '%s\n%s\n' "$current" "$release" | sort -V | tail -n 1)" != "$release" ]; then
  die "refusing to move from $current to the older $release"
fi

gpg --quiet --dearmor --output "$work/key.gpg" "$root/keys/aws-emulator.asc"

# Prints the SHA-256 of the release's .deb for one architecture, once checked.
checked_sha256() { # deb-arch elf-machine
  local url="$base/aws-emulator_${release}-1_$1.deb"
  local deb="$work/aws-emulator_$1.deb"
  fetch "$url" "$deb"
  fetch "$url.sig" "$deb.sig"
  gpgv --quiet --keyring "$work/key.gpg" "$deb.sig" "$deb" 2>/dev/null ||
    die "$url: its signature doesn't verify against keys/aws-emulator.asc"
  local control
  control="$(dpkg-deb --field "$deb" Package Version Architecture)" || die "$url isn't a readable .deb"
  [ "$control" = "$(printf 'Package: aws-emulator\nVersion: %s-1\nArchitecture: %s' "$release" "$1")" ] ||
    die "$url has unexpected control fields: $(tr '\n' ' ' <<<"$control")"
  # The binary's first 20 bytes: the ELF magic, then (bytes 18 and 19) its machine.
  local header
  header="$(
    set +o pipefail
    dpkg-deb --fsys-tarfile "$deb" 2>/dev/null |
      tar -xO ./opt/aws-emulator/bin/aws-emulator 2>/dev/null |
      od -An -tx1 -N20 | tr -d ' \n'
  )"
  [ ${#header} -eq 40 ] || die "$url has no readable opt/aws-emulator/bin/aws-emulator"
  [ "${header:0:8}" = 7f454c46 ] || die "$url: aws-emulator isn't an ELF binary"
  [ "${header:36:4}" = "$2" ] || die "$url: aws-emulator is for ELF machine ${header:36:4}, not $2"
  sha256sum "$deb" | cut -d' ' -f1
}

echo "dev-bump-emulator: checking AWS Emulator $release's packages"
# ELF machines, little-endian: x86-64 is 0x3e, AArch64 0xb7.
amd64="$(checked_sha256 amd64 3e00)"
arm64="$(checked_sha256 arm64 b700)"

# ship-catalog.sh reads the release from release.json, so it's written first;
# when shipping fails, the old one goes back, so both files stay at one release.
cp "$pin" "$work/release.json.before"
jq -n --arg release "$release" --arg amd64 "$amd64" --arg arm64 "$arm64" \
  '{release: $release, sha256: {amd64: $amd64, arm64: $arm64}}' >"$pin"
if ! "$root/scripts/ship-catalog.sh"; then
  cp "$work/release.json.before" "$pin"
  die "could not ship $release's catalog; $pin names $current again"
fi
echo "dev-bump-emulator: $pin names AWS Emulator $release"
echo "dev-bump-emulator: reload the dev shell (direnv reload), add categories for any new"
echo "service (just test-unit names them), and open a pull request with both files"
