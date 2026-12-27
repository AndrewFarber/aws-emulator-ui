# AWS Emulator for the dev shell: AWS's official prebuilt package (a Rust
# binary in a .deb), repackaged for Nix. The release and each package's
# SHA-256 come from src/engine/container/release.json, the one file that names
# the release AWS Emulator UI supports; the container image reads it too.
# `just dev-bump-emulator` moves it, after checking AWS's signature
# (scripts/just/dev-bump-emulator.sh). Linux only: AWS ships no macOS build.
{
  lib,
  stdenv,
  fetchurl,
  dpkg,
  autoPatchelfHook,
  makeBinaryWrapper,
  versionCheckHook,
  curl,
  jq,
}:

let
  pin = lib.importJSON ../src/engine/container/release.json;

  # Debian's name for each system's architecture.
  debArch =
    {
      x86_64-linux = "amd64";
      aarch64-linux = "arm64";
    }
    .${stdenv.hostPlatform.system}
      or (throw "AWS ships no aws-emulator for ${stdenv.hostPlatform.system}");
in
stdenv.mkDerivation (finalAttrs: {
  pname = "aws-emulator";
  version = pin.release;

  src = fetchurl {
    url = "https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS/aws-emulator_${pin.release}-1_${debArch}.deb";
    hash = "sha256:${pin.sha256.${debArch}}";
  };

  strictDeps = true;
  __structuredAttrs = true;

  # dpkg's setup hook unpacks the .deb into ./root, which becomes the source
  # root. It holds opt/aws-emulator/{bin/aws-emulator,THIRD_PARTY_LICENSES};
  # the package's maintainer scripts only add the /usr/bin symlink, which
  # $out/bin replaces.
  nativeBuildInputs = [
    dpkg
    autoPatchelfHook
    makeBinaryWrapper
  ];

  dontConfigure = true;
  dontBuild = true;

  # AWS already strips the binary; another pass over its 1.4 GB gains nothing.
  # It links only against glibc, which autoPatchelf points at the store.
  dontStrip = true;

  installPhase = ''
    runHook preInstall
    install -Dm755 opt/aws-emulator/bin/aws-emulator $out/libexec/aws-emulator
    install -Dm644 opt/aws-emulator/THIRD_PARTY_LICENSES -t $out/share/doc/aws-emulator
    runHook postInstall
  '';

  # Telemetry is on upstream; default it to off. --set-default keeps a value
  # the person exported. Wrapped after autoPatchelf (fixupPhase), so it
  # patches the real binary.
  postFixup = ''
    makeBinaryWrapper $out/libexec/aws-emulator $out/bin/aws-emulator \
      --set-default EMULATOR_TELEMETRY off
  '';

  doInstallCheck = true;
  nativeInstallCheckInputs = [
    versionCheckHook
    curl
    jq
  ];

  # Beyond `--version`: start the server, find its health route and CA in its
  # startup log, query the route over TLS, and check telemetry is off. The
  # sandbox is offline with loopback only; port 0 lets the system pick.
  installCheckPhase = ''
    runHook preInstallCheck

    export HOME=$TMPDIR/home
    mkdir -p "$HOME"
    unset EMULATOR_TELEMETRY EMULATOR_CONFIG

    # The first string value of a key anywhere in the log's JSON lines.
    field() { # log key
      jq -nrR --arg k "$2" 'first(inputs | fromjson? | .. | objects | .[$k]? // empty | strings)' "$1"
    }

    log=$TMPDIR/emulator.log
    $out/bin/aws-emulator --port 0 --idle-timeout 120 >"$log" 2>&1 &
    pid=$!
    health= ca=
    for _ in $(seq 120); do
      health=$(field "$log" health_check_url)
      ca=$(field "$log" ca_file)
      [[ -n "$health" && -n "$ca" ]] && break
      kill -0 $pid 2>/dev/null || { cat "$log" >&2; echo "aws-emulator exited during startup" >&2; exit 1; }
      sleep 0.5
    done
    if [[ -z "$health" || -z "$ca" ]]; then
      cat "$log" >&2
      echo "no health_check_url or ca_file in the startup log" >&2
      kill $pid
      exit 1
    fi
    status=$(curl -fsS --cacert "$ca" "$health") || { cat "$log" >&2; kill $pid; exit 1; }
    kill $pid
    wait $pid || true
    if [[ "$status" != ok ]]; then
      echo "health check at $health returned '$status', expected 'ok'" >&2
      exit 1
    fi
    if ! grep -q "telemetry: disabled" "$log"; then
      cat "$log" >&2
      echo "telemetry isn't off by default" >&2
      exit 1
    fi

    runHook postInstallCheck
  '';

  meta = {
    description = "Local emulator of the AWS APIs, from AWS's official prebuilt package";
    homepage = "https://aws.amazon.com/products/developer-tools/emulator/";
    changelog = "https://github.com/aws/aws-emulator/releases/tag/v${finalAttrs.version}";
    # CC0 for the emulator itself, Apache-2.0 for its vendor/ directory;
    # bundled crates' licenses are in share/doc/aws-emulator.
    license = with lib.licenses; [
      cc0
      asl20
    ];
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
    platforms = [
      "x86_64-linux"
      "aarch64-linux"
    ];
    mainProgram = "aws-emulator";
  };
})
