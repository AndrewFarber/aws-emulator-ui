#!/usr/bin/env bash
# Moves AWS Emulator UI to another AWS Emulator release: writes the release and
# its packages' SHA-256s to src/engine/container/release.json, the one file
# naming the release (the dev shell's aws-emulator, nix/aws-emulator.nix, and
# the container image read it), then ships that release's published catalog
# (scripts/ship-catalog.sh). Commit both in one pull request: check.yml then
# runs the tests with the new emulator and its catalog.
#
# Each package (amd64, arm64) is AWS's LTS .deb, downloaded with its .sig and
# kept only when the signature verifies against AWS's key (keys/aws-emulator.asc,
# fingerprint 98BC F336 A3BE 53B7 34E9 67C5 2E5B F49B D940 F624), its control
# fields name that package, version and architecture, and its binary is an
# ELF for that architecture. It refuses to move to an older release.
#
# The release is the newest LTS one in AWS's versions.json, or the one given.
# Its catalog must be published first: publish-catalog.yml publishes every new
# LTS release's catalog daily (or run it by hand).
#
# Run it in the dev shell (gpgv, dpkg-deb, curl, jq, gh): `just emulator-release`.
# Usage: emulator-release.sh [release]
set -euo pipefail

base=https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pin="$root/src/engine/container/release.json"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export GNUPGHOME="$work/gnupg"
mkdir -m 700 "$GNUPGHOME"

die() {
  echo "emulator-release: $*" >&2
  exit 1
}

fetch() { # url file
  curl -fsSL --proto '=https' --tlsv1.2 "$1" -o "$2" || die "could not download $1"
}

if [ $# -ge 1 ]; then
  release="$1"
else
  fetch "$base/versions.json" "$work/versions.json"
  # AWS's versions have four parts; its packages are named with the first
  # three, then "-1".
  newest="$(jq -r '
    .versions[]
    | select(.productId == "aws-emulator" and .releaseStream == "LTS")
    | .version
    | select(type == "string" and test("^[0-9]+(\\.[0-9]+){3}$"))
  ' "$work/versions.json" | sort -V | tail -n 1)" || die "unexpected versions.json layout"
  [ -n "$newest" ] || die "no LTS release in versions.json"
  [[ "$newest" == *.1 ]] || die "the newest version, $newest, doesn't end in .1; its package's name is unknown"
  release="${newest%.1}"
fi
[[ "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "$release isn't a release like 1.0.1325"

current="$(jq -r .release "$pin")"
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

echo "emulator-release: checking AWS Emulator $release's packages"
# ELF machines, little-endian: x86-64 is 0x3e, AArch64 0xb7.
amd64="$(checked_sha256 amd64 3e00)"
arm64="$(checked_sha256 arm64 b700)"

jq -n --arg release "$release" --arg amd64 "$amd64" --arg arm64 "$arm64" \
  '{release: $release, sha256: {amd64: $amd64, arm64: $arm64}}' >"$pin"
echo "emulator-release: $pin names AWS Emulator $release"

"$root/scripts/ship-catalog.sh"
echo "emulator-release: reload the dev shell (direnv reload), add categories for any new"
echo "service (just test-unit names them), and open a pull request with both files"
