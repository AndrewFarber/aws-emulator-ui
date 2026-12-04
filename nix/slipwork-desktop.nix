{
  lib,
  buildNpmPackage,
  electron,
  makeWrapper,
  nodejs_22,
  slipwork,
}:

let
  pinned = (lib.importJSON ../src/desktop/package.json).devDependencies.electron;
in
# src/desktop's types and smoke test target one Electron; run the same one.
# Bump the pin in src/desktop/package.json whenever flake.lock moves nixpkgs'.
assert lib.assertMsg (electron.version == pinned)
  "nixpkgs' electron is ${electron.version}, but src/desktop/package.json pins ${pinned}; bump them together";
buildNpmPackage {
  pname = "slipwork-desktop";
  inherit (slipwork) version;

  # The main process and preload import the UI's protocol types.
  src = lib.fileset.toSource {
    root = ../src;
    fileset = lib.fileset.unions [
      ../src/desktop/package.json
      ../src/desktop/package-lock.json
      ../src/desktop/tsconfig.json
      ../src/desktop/build.mjs
      ../src/desktop/src
      ../src/frontend/src/api/bridge.ts
      ../src/frontend/src/api/types.ts
    ];
  };
  sourceRoot = "source/desktop";

  nodejs = nodejs_22;
  # Update after changing src/desktop/package-lock.json: set to lib.fakeHash,
  # build, and copy the hash from the error.
  npmDepsHash = "sha256-/csCZnd5PDs/MuVTvlYbobPL92eFMjOiZ/waKl0hkjw=";
  npmFlags = [ "--ignore-scripts" ];
  # Electron comes from nixpkgs; npm's prebuilt binary doesn't run on NixOS.
  env.ELECTRON_SKIP_BINARY_DOWNLOAD = "1";

  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall
    app=$out/share/slipwork-desktop
    mkdir -p $app
    cp package.json $app/
    cp -r dist $app/
    # SLIPWORK_DEV_URL is for `just dev-desktop` only: the page it names gets
    # the whole bridge, without the CSP, so the package never honours it.
    makeWrapper ${lib.getExe electron} $out/bin/slipwork-desktop \
      --add-flags $app \
      --set SLIPWORK_ENGINE ${slipwork}/bin/slipwork-engine \
      --set SLIPWORK_RENDERER_DIR ${slipwork.web} \
      --unset SLIPWORK_DEV_URL
    runHook postInstall
  '';

  meta = {
    description = "The slipwork desktop app: run local AWS emulators and see what they can do";
    homepage = "https://github.com/AndrewFarber/slipwork";
    license = lib.licenses.mit;
    # Built and tested on Linux; nixpkgs' Electron is packaged differently on macOS.
    platforms = lib.platforms.linux;
    mainProgram = "slipwork-desktop";
  };
}
