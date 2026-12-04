#!/usr/bin/env bash
# Pin nix/aws-emulator.json to an AWS Emulator release, for every supported
# architecture, after checking AWS's GPG signature on each package.
#
#   scripts/update-aws-emulator.sh            # latest release in versions.json
#   scripts/update-aws-emulator.sh 1.0.1031   # a specific release
set -euo pipefail

BASE="https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS"
KEY_URL="https://downloads.aws.com/keys/gpg/current.asc"
# AWS's published fingerprint for the package signing key (ssm-publishing@amazon.com).
FINGERPRINT="98BCF336A3BE53B734E967C52E5BF49BD940F624"
ARCHES=(amd64 arm64)
PIN_FILE="$(git rev-parse --show-toplevel)/nix/aws-emulator.json"

if [[ -n "${1:-}" ]]; then
  version="$1"
else
  # versions.json lists e.g. "1.0.1036.1"; package URLs use "1.0.1036" and a
  # "-1" package revision, which nix/aws-emulator.nix hard-codes. Refuse
  # anything else rather than silently pin a different build.
  latest="$(curl -fsSL --max-time 30 "$BASE/versions.json" |
    jq -r '.versions[].version' | sort -V | tail -1)"
  [[ "$latest" =~ ^([0-9]+\.[0-9]+\.[0-9]+)\.1$ ]] || {
    echo "latest release '$latest' doesn't end in .1; the -1 package URL may be wrong." >&2
    echo "Check $BASE/versions.json and nix/aws-emulator.nix, or pass a version." >&2
    exit 1
  }
  version="${BASH_REMATCH[1]}"
fi
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || {
  echo "bad version: $version" >&2
  exit 1
}

current="$(jq -r '.version' "$PIN_FILE")"
complete=true
for arch in "${ARCHES[@]}"; do
  [[ -n "$(jq -r --arg a "$arch" '.hashes[$a] // empty' "$PIN_FILE")" ]] || complete=false
done
if [[ "$version" == "$current" && "$complete" == true ]]; then
  echo "already at $version"
  exit 0
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export GNUPGHOME="$tmp/gnupg"
mkdir -m 700 "$GNUPGHOME"
curl -fsSL --max-time 30 -o "$tmp/key.asc" "$KEY_URL"
gpg --quiet --import "$tmp/key.asc"

pin="$(jq -n --arg v "$version" '{version: $v, hashes: {}}')"
for arch in "${ARCHES[@]}"; do
  deb="aws-emulator_${version}-1_${arch}.deb"
  echo "downloading $deb..."
  curl -fsSL --max-time 600 -o "$tmp/$deb" "$BASE/$deb"
  curl -fsSL --max-time 30 -o "$tmp/$deb.sig" "$BASE/$deb.sig"
  # Require a good signature made by AWS's key specifically: the last field
  # of VALIDSIG is the signing key's primary fingerprint. VALIDSIG alone also
  # appears for a signature by an expired or revoked key (EXPKEYSIG,
  # REVKEYSIG), so require GOODSIG too. Capture first: grep -q on a pipe can
  # exit before gpg finishes writing, and pipefail then fails a good check.
  status="$(gpg --status-fd 1 --verify "$tmp/$deb.sig" "$tmp/$deb" 2>/dev/null)" || true
  if ! grep -qE "^\[GNUPG:\] VALIDSIG .* $FINGERPRINT$" <<<"$status" ||
    ! grep -qE "^\[GNUPG:\] GOODSIG " <<<"$status"; then
    echo "no valid signature by $FINGERPRINT on $deb; refusing to update" >&2
    exit 1
  fi
  hash="$(nix hash file --type sha256 --sri "$tmp/$deb")"
  echo "  signature OK, $hash"
  pin="$(jq --arg a "$arch" --arg h "$hash" '.hashes[$a] = $h' <<<"$pin")"
  rm -f "$tmp/$deb"
done

jq . <<<"$pin" >"$PIN_FILE"
echo "aws-emulator: $current -> $version"
echo "next: nix build .#aws-emulator && direnv reload"
