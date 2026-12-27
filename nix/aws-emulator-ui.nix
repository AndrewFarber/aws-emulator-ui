{
  lib,
  buildNpmPackage,
  importNpmLock,
  electron,
  makeDesktopItem,
  makeWrapper,
  nodejs_22,
  # The shipped catalog (nix/catalog.nix): <release>/, which the bundle copies.
  catalog,
}:

let
  desktopPackage = lib.importJSON ../src/desktop/package.json;

  # The app's version, as Electron reports it (app.getVersion()): one source, package.json.
  inherit (desktopPackage) version;

  pinned = desktopPackage.devDependencies.electron;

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
      pname = "aws-emulator-ui-web";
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
          ../src/engine/src/calls/regions.ts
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
      env.EMU_UI_WEB_OUT = "dist";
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
      pname = "aws-emulator-ui-engine-deps";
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

  # The main process bundles the engine, and imports the UI's bridge types.
  desktopFiles = lib.fileset.unions [
    ../src/desktop/package.json
    ../src/desktop/package-lock.json
    ../src/desktop/tsconfig.json
    ../src/desktop/build.mjs
    ../src/desktop/src
    ../src/desktop/assets
    ../src/engine/src
    # The image a container instance runs, which build.mjs copies into dist/.
    ../src/engine/container
    ../src/engine/release.json
    ../src/frontend/src/api/bridge.ts
    ../src/frontend/src/api/types.ts
  ];

  # The app menu's entry; its icon is the desktop icons installed below.
  desktopItem = makeDesktopItem {
    name = "aws-emulator-ui";
    desktopName = "AWS Emulator UI";
    genericName = "AWS Emulator console";
    comment = "Run the AWS Emulator locally, see what it holds, and deploy CDK apps onto it";
    exec = "aws-emulator-ui %U";
    icon = "aws-emulator-ui";
    categories = [ "Development" ];
    startupNotify = true;
  };
in
# src/desktop's types and smoke test target one Electron; run the same one.
# Bump the pin in src/desktop/package.json whenever flake.lock moves nixpkgs'.
assert lib.assertMsg (electron.version == pinned)
  "nixpkgs' electron is ${electron.version}, but src/desktop/package.json pins ${pinned}; bump them together";
buildNpmPackage (
  npmDepsOf ../src/desktop
  // {
    pname = "aws-emulator-ui";
    inherit version;

    src = lib.fileset.toSource {
      root = ../src;
      fileset = desktopFiles;
    };
    sourceRoot = "source/desktop";

    nodejs = nodejs_22;
    npmFlags = [ "--ignore-scripts" ];
    # Electron comes from nixpkgs; npm's prebuilt binary doesn't run on NixOS.
    env.ELECTRON_SKIP_BINARY_DOWNLOAD = "1";

    # esbuild resolves the engine's imports from src/engine/node_modules, and
    # build.mjs copies the catalog from src/engine/catalogs. Only sourceRoot is
    # writable after unpacking, so open the engine's folder too.
    postUnpack = ''
      chmod -R u+w source/engine
    '';
    preBuild = ''
      ln -s ${engineDeps}/node_modules ../engine/node_modules
      ln -s ${catalog} ../engine/catalogs
    '';

    nativeBuildInputs = [ makeWrapper ];

    installPhase = ''
      runHook preInstall
      app=$out/share/aws-emulator-ui
      mkdir -p $app
      cp package.json $app/
      cp -r dist $app/
      # EMU_UI_DEV_URL is for `just run-vite` only: the page it names gets
      # the whole bridge, without the CSP, so the package never honours it.
      # It starts the aws-emulator on the person's PATH: AWS Emulator UI doesn't ship one.
      makeWrapper ${lib.getExe electron} $out/bin/aws-emulator-ui \
        --add-flags $app \
        --set EMU_UI_RENDERER_DIR ${web} \
        --unset EMU_UI_DEV_URL
      # The app menu's entry, and its icon at each size of the freedesktop icon theme.
      install -D --mode=0644 --target-directory=$out/share/applications \
        ${desktopItem}/share/applications/aws-emulator-ui.desktop
      for icon in assets/desktop-icons/desktop-icon-*.png; do
        size="$(basename "$icon" .png)"
        size="''${size#desktop-icon-}"
        install -D --mode=0644 "$icon" \
          "$out/share/icons/hicolor/''${size}x''${size}/apps/aws-emulator-ui.png"
      done
      runHook postInstall
    '';

    # Its parts, for builds that need one alone: just test-nix-run fetches the npm
    # dependencies of web and engineDeps.
    passthru = {
      inherit
        web
        engineDeps
        desktopFiles
        catalog
        ;
    };

    meta = {
      description = "The AWS Emulator UI desktop app: run local AWS emulators and see what they can do";
      homepage = "https://github.com/AndrewFarber/aws-emulator-ui";
      license = lib.licenses.mit;
      # Built and tested on Linux; nixpkgs' Electron is packaged differently on macOS.
      platforms = lib.platforms.linux;
      mainProgram = "aws-emulator-ui";
    };
  }
)
