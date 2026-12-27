# AWS Emulator for the dev shell: the package from the flake input
# aws-emulator (github:AndrewFarber/aws-emulator-nix), which repackages AWS's
# official prebuilt .deb, at the release src/engine/release.json names rather
# than the input's own. release.json is the one file that names the release
# AWS Emulator UI supports; the shipped catalog and the container image read
# it too. `just dev-bump-emulator` moves it, after checking AWS's signature
# (scripts/just/dev-bump-emulator.sh). Linux only: AWS ships no macOS build.
{
  lib,
  stdenv,
  fetchurl,
  # The input's package, built at the release it pins.
  aws-emulator,
}:

let
  pin = lib.importJSON ../src/engine/release.json;

  # Debian's name for each system's architecture.
  debArch =
    {
      x86_64-linux = "amd64";
      aarch64-linux = "arm64";
    }
    .${stdenv.hostPlatform.system}
      or (throw "AWS ships no aws-emulator for ${stdenv.hostPlatform.system}");
in
aws-emulator.overrideAttrs {
  version = pin.release;
  src = fetchurl {
    url = "https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS/aws-emulator_${pin.release}-1_${debArch}.deb";
    hash = "sha256:${pin.sha256.${debArch}}";
  };
}
