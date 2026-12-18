{
  lib,
  buildNpmPackage,
  importNpmLock,
  electron,
  makeWrapper,
  nodejs_22,
  aws-emulator ? null, # put on PATH for managed instances; null where AWS ships none
}:

let
  version = "0.1.0";

  pinned = (lib.importJSON ../src/desktop/package.json).devDependencies.electron;

  # A package's npm dependencies, each fetched from its lockfile's resolved URL and
  # checked against its integrity hash, so a lockfile change needs no other edit.
  # (Bundled dependencies, which have neither, come inside their parent's tarball.)
  npmDepsOf = folder: {
    npmDeps = importNpmLock {
      package = lib.importJSON (folder + "/package.json");
      packageLock = lib.importJSON (folder + "/package-lock.json");
    };
    inherit (importNpmLock) npmConfigHook;
  };

  # The desktop app's UI (src/frontend), built by Vite. The desktop app serves it.
  web = buildNpmPackage (
    npmDepsOf ../src/frontend
    // {
      pname = "slipwork-web";
      inherit version;

      # The UI imports the engine's protocol types from src/engine.
      src = lib.fileset.toSource {
        root = ../src;
        fileset = lib.fileset.unions [
          ../src/frontend/package.json
          ../src/frontend/package-lock.json
          ../src/frontend/index.html
          ../src/frontend/vite.config.ts
          ../src/frontend/tsconfig.json
          ../src/frontend/tsconfig.app.json
          ../src/frontend/tsconfig.node.json
          # tsc -b type-checks the unit tests too (tsconfig.json references them).
          ../src/frontend/tsconfig.test.json
          ../src/frontend/test
          ../src/frontend/src
          ../src/engine/src/protocol.ts
          ../src/engine/src/catalog/categories.ts
          ../src/engine/src/errors.ts
          ../src/engine/src/sdk.ts
        ];
      };
      sourceRoot = "source/frontend";

      # The UI type-checks against the AWS SDK's types (src/engine/src/sdk.ts),
      # from the engine's dependencies. Only sourceRoot is writable after unpacking.
      postUnpack = ''
        chmod -R u+w source/engine
      '';
      preBuild = ''
        ln -s ${engineDeps}/node_modules ../engine/node_modules
      '';

      nodejs = nodejs_22;
      npmFlags = [ "--ignore-scripts" ];

      # Build in place, not into src/desktop (see vite.config.ts).
      env.SLIPWORK_WEB_OUT = "dist";
      installPhase = ''
        runHook preInstall
        cp -r dist $out
        runHook postInstall
      '';
    }
  );

  # The engine's npm dependencies (the AWS SDK's core, the CDK toolkit), which
  # the desktop app's bundle is built from, and its dev dependencies (the AWS
  # SDK's client packages), whose types the UI type-checks against.
  engineDeps = buildNpmPackage (
    npmDepsOf ../src/engine
    // {
      pname = "slipwork-engine-deps";
      inherit version;
      src = lib.fileset.toSource {
        root = ../src/engine;
        fileset = lib.fileset.unions [
          ../src/engine/package.json
          ../src/engine/package-lock.json
        ];
      };
      nodejs = nodejs_22;
      npmFlags = [ "--ignore-scripts" ];
      dontNpmBuild = true;
      installPhase = ''
        runHook preInstall
        mkdir -p $out
        cp -r node_modules $out/
        # npm's hidden lockfile names each package's tarball in the store, which
        # would keep every tarball in the app's closure. Nothing reads it.
        rm $out/node_modules/.package-lock.json
        runHook postInstall
      '';
    }
  );
in
# src/desktop's types and smoke test target one Electron; run the same one.
# Bump the pin in src/desktop/package.json whenever flake.lock moves nixpkgs'.
assert lib.assertMsg (electron.version == pinned)
  "nixpkgs' electron is ${electron.version}, but src/desktop/package.json pins ${pinned}; bump them together";
buildNpmPackage (
  npmDepsOf ../src/desktop
  // {
    pname = "slipwork-desktop";
    inherit version;

    # The main process bundles the engine, and imports the UI's bridge types.
    src = lib.fileset.toSource {
      root = ../src;
      fileset = lib.fileset.unions [
        ../src/desktop/package.json
        ../src/desktop/package-lock.json
        ../src/desktop/tsconfig.json
        ../src/desktop/build.mjs
        ../src/desktop/src
        ../src/engine/src
        ../src/engine/catalogs
        ../src/frontend/src/api/bridge.ts
        ../src/frontend/src/api/types.ts
      ];
    };
    sourceRoot = "source/desktop";

    nodejs = nodejs_22;
    npmFlags = [ "--ignore-scripts" ];
    # Electron comes from nixpkgs; npm's prebuilt binary doesn't run on NixOS.
    env.ELECTRON_SKIP_BINARY_DOWNLOAD = "1";

    # esbuild resolves the engine's imports from src/engine/node_modules. Only
    # sourceRoot is writable after unpacking, so open the engine's folder too.
    postUnpack = ''
      chmod -R u+w source/engine
    '';
    preBuild = ''
      ln -s ${engineDeps}/node_modules ../engine/node_modules
    '';

    nativeBuildInputs = [ makeWrapper ];

    installPhase = ''
      runHook preInstall
      app=$out/share/slipwork-desktop
      mkdir -p $app
      cp package.json $app/
      cp -r dist $app/
      # SLIPWORK_DEV_URL is for `just dev-desktop` only: the page it names gets
      # the whole bridge, without the CSP, so the package never honours it.
      # A user's own aws-emulator on PATH wins; the pinned one is the fallback.
      makeWrapper ${lib.getExe electron} $out/bin/slipwork-desktop \
        --add-flags $app \
        --set SLIPWORK_RENDERER_DIR ${web} \
        --unset SLIPWORK_DEV_URL \
        ${lib.optionalString (aws-emulator != null) "--suffix PATH : ${lib.makeBinPath [ aws-emulator ]}"}
      runHook postInstall
    '';

    passthru = { inherit web engineDeps; };

    meta = {
      description = "The slipwork desktop app: run local AWS emulators and see what they can do";
      homepage = "https://github.com/AndrewFarber/slipwork";
      license = lib.licenses.mit;
      # Built and tested on Linux; nixpkgs' Electron is packaged differently on macOS.
      platforms = lib.platforms.linux;
      mainProgram = "slipwork-desktop";
    };
  }
)
