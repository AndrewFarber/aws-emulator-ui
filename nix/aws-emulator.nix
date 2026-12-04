{
  lib,
  stdenv,
  fetchurl,
  dpkg,
  autoPatchelfHook,
}:

# AWS Emulator, repackaged from AWS's official .deb packages.
#
# The version and per-architecture hashes live in aws-emulator.json. Update
# them with `just update-emulator`, which checks AWS's GPG signature on every
# package before accepting its hash. Old versions stay downloadable at their
# versioned URL; the list is LTS/versions.json.
let
  pin = lib.importJSON ./aws-emulator.json;
  debArch =
    {
      x86_64-linux = "amd64";
      aarch64-linux = "arm64";
    }
    .${stdenv.hostPlatform.system}
      or (throw "aws-emulator: unsupported system ${stdenv.hostPlatform.system}");
in
stdenv.mkDerivation (finalAttrs: {
  pname = "aws-emulator";
  inherit (pin) version;

  src = fetchurl {
    url = "https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS/aws-emulator_${finalAttrs.version}-1_${debArch}.deb";
    hash = pin.hashes.${debArch};
  };

  nativeBuildInputs = [
    dpkg
    autoPatchelfHook
  ];

  unpackPhase = ''
    runHook preUnpack
    dpkg-deb -x "$src" .
    runHook postUnpack
  '';

  installPhase = ''
    runHook preInstall
    install -Dm755 opt/aws-emulator/bin/aws-emulator $out/bin/aws-emulator
    install -Dm644 opt/aws-emulator/THIRD_PARTY_LICENSES $out/share/doc/aws-emulator/THIRD_PARTY_LICENSES
    runHook postInstall
  '';

  doInstallCheck = true;
  installCheckPhase = ''
    runHook preInstallCheck
    $out/bin/aws-emulator --version | grep -qF "Version: ${finalAttrs.version}"
    runHook postInstallCheck
  '';

  meta = {
    description = "Local emulator of the AWS APIs";
    homepage = "https://github.com/aws/aws-emulator";
    license = lib.licenses.cc0;
    platforms = [
      "x86_64-linux"
      "aarch64-linux"
    ];
    mainProgram = "aws-emulator";
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
  };
})
