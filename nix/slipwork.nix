{
  lib,
  buildGoModule,
  buildNpmPackage,
  makeWrapper,
  nodejs_22,
  aws-emulator ? null, # for `slipwork start`; null where AWS ships none (macOS)
}:

let
  version = "0.1.0";

  # The desktop app's UI (src/frontend), built by Vite. The desktop app serves it.
  web = buildNpmPackage {
    pname = "slipwork-web";
    inherit version;

    src = lib.fileset.toSource {
      root = ../src/frontend;
      fileset = lib.fileset.unions [
        ../src/frontend/package.json
        ../src/frontend/package-lock.json
        ../src/frontend/index.html
        ../src/frontend/vite.config.ts
        ../src/frontend/tsconfig.json
        ../src/frontend/tsconfig.app.json
        ../src/frontend/tsconfig.node.json
        ../src/frontend/src
      ];
    };

    nodejs = nodejs_22;
    # Update after changing package-lock.json: set to lib.fakeHash, build, and
    # copy the hash from the error.
    npmDepsHash = "sha256-Hq3/rZysoCYG6eeWobWYrjtgbnZibTv8wcFL8jCKXKw=";
    npmFlags = [ "--ignore-scripts" ];

    # Build in place, not into src/desktop (see vite.config.ts).
    env.SLIPWORK_WEB_OUT = "dist";
    installPhase = ''
      runHook preInstall
      cp -r dist $out
      runHook postInstall
    '';
  };
in
buildGoModule (finalAttrs: {
  pname = "slipwork";
  inherit version;

  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../go.mod
      ../go.sum
      ../src/cli
      ../src/engine
    ];
  };

  vendorHash = "sha256-YqT8Z5F4Fk/CzHwrAsyVLGQ0qY3OClofun9s4SFLpM8=";

  # One binary: slipwork serves the engine when run as slipwork-engine, a link
  # made below, so the package carries the SDK-heavy code once.
  subPackages = [ "src/cli" ];
  env.CGO_ENABLED = 0;
  ldflags = [
    "-s"
    "-w"
    "-X main.version=${finalAttrs.version}"
  ];

  nativeBuildInputs = lib.optional (aws-emulator != null) makeWrapper;
  # Go names the binary after its folder (src/cli); the command is `slipwork`.
  # A user's own aws-emulator on PATH wins; the pinned one is the fallback, for
  # `slipwork start` and for the desktop app's engine.
  postInstall = ''
    mv $out/bin/cli $out/bin/slipwork
  ''
  + lib.optionalString (aws-emulator != null) ''
    wrapProgram $out/bin/slipwork --suffix PATH : ${lib.makeBinPath [ aws-emulator ]}
  ''
  # After wrapping: the link runs the wrapper, whose exec -a "$0" keeps the
  # name slipwork-engine for the binary to see.
  + ''
    ln -s slipwork $out/bin/slipwork-engine
  '';

  passthru = { inherit web; };

  meta = {
    description = "Run AWS Emulator locally and prepare CDK apps to deploy into it";
    homepage = "https://github.com/AndrewFarber/slipwork";
    license = lib.licenses.mit;
    platforms = lib.platforms.unix;
    mainProgram = "slipwork";
  };
})
