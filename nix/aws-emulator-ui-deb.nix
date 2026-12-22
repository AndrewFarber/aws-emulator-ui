# The .debs, for people without Nix; publish-app.yml publishes them as GitHub releases.
# Nix users install aws-emulator-ui instead.
#
# It's aws-emulator-ui's build (the same npm dependencies, engine bundle and UI)
# packaged by Electron Forge (src/desktop/forge.config.mjs) around Electron's
# official Linux binaries rather than nixpkgs' Electron, so nothing in it points
# into /nix/store and it runs on the system's own libraries. Both architectures
# come from any build machine: the app has no native modules, so packaging for
# arm64 only means using arm64's Electron zip.
{
  lib,
  fetchurl,
  linkFarm,
  dpkg,
  aws-emulator-ui,
}:

let
  electronVersion = (lib.importJSON ../src/desktop/package.json).devDependencies.electron;

  # Electron's official zips, by their hashes in the release's SHASUMS256.txt.
  # Bump them with the electron pin in src/desktop/package.json:
  #   curl -sL https://github.com/electron/electron/releases/download/v<version>/SHASUMS256.txt
  # then `nix hash convert --hash-algo sha256 --to sri <hash>` for each zip.
  electronHashes = {
    x64 = "sha256-4dB3x6CH1+NENQ6gxc0rfcWvPZv3l5R0844PwaVguHU=";
    arm64 = "sha256-PaBMRQ+mguO4CWHpKpGKHCoaEHllJ6fmPex7jkZrYzQ=";
  };

  electronZip =
    arch:
    let
      name = "electron-v${electronVersion}-linux-${arch}.zip";
    in
    {
      inherit name;
      path = fetchurl {
        url = "https://github.com/electron/electron/releases/download/v${electronVersion}/${name}";
        hash = electronHashes.${arch};
      };
    };

  # The folder Forge's packager reads Electron's zips from, under the names it looks for.
  electronZips = linkFarm "electron-${electronVersion}-zips" (
    map electronZip (lib.attrNames electronHashes)
  );

  archs = lib.concatStringsSep "," (lib.attrNames electronHashes);
in
aws-emulator-ui.overrideAttrs (old: {
  pname = "aws-emulator-ui-deb";

  src = lib.fileset.toSource {
    root = ../src;
    fileset = lib.fileset.unions [
      aws-emulator-ui.passthru.desktopFiles
      ../src/desktop/forge.config.mjs
      ../src/desktop/deb
    ];
  };

  # electron-installer-debian runs dpkg-deb; it sets root ownership itself.
  nativeBuildInputs = old.nativeBuildInputs ++ [ dpkg ];

  # A copy of the engine's dependencies, not aws-emulator-ui's link to them:
  # esbuild names each bundled module's real path in a comment, which through
  # the link is a /nix/store path. build.mjs copies the catalog's files out of
  # its link, so the link itself leaves no trace in the .deb.
  preBuild = ''
    cp -r ${aws-emulator-ui.passthru.engineDeps}/node_modules ../engine/node_modules
    ln -s ${aws-emulator-ui.passthru.catalog} ../engine/catalogs
  '';

  # After `npm run build` (the engine bundle in dist/): the scripts in the CDK
  # toolkit's dependencies (dist/node_modules) got Nix's interpreters when
  # engineDeps was built, so give them back the system's; then the UI, where the
  # app looks for it by default (renderer/, next to dist/); then Forge.
  postBuild = ''
    grep --recursive --files-with-matches --null '^#!/nix/store/' dist/node_modules |
      xargs --null --no-run-if-empty \
        sed --in-place --regexp-extended '1s|^#!/nix/store/[^ ]*/bin/([^ ]+)|#!/usr/bin/env \1|'
    cp -r ${aws-emulator-ui.passthru.web} renderer
    chmod -R u+w renderer
    # Forge's system check and its caches want a writable home.
    export HOME="$TMPDIR"
    EMU_UI_ELECTRON_ZIP_DIR=${electronZips} \
      ./node_modules/.bin/electron-forge make --platform linux --arch ${archs}
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p $out
    cp out/make/deb/*/*.deb $out/
    runHook postInstall
  '';

  # A .deb is for systems without Nix: no file in it may point into /nix/store.
  doInstallCheck = true;
  installCheckPhase = ''
    runHook preInstallCheck
    for deb in $out/*.deb; do
      contents="$(mktemp -d)"
      dpkg-deb --extract "$deb" "$contents"
      if grep --recursive --files-with-matches --fixed-strings /nix/store "$contents"; then
        echo "$deb: the files above point into /nix/store" >&2
        exit 1
      fi
    done
    runHook postInstallCheck
  '';

  # A .deb, not a program to run.
  meta = removeAttrs old.meta [ "mainProgram" ] // {
    description = "The AWS Emulator UI desktop app as a .deb, for Debian and Ubuntu without Nix";
  };
})
