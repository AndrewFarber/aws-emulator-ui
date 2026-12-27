# The catalog the app ships: the published GitHub release catalog-<release>
# of the release src/engine/release.json names, each file
# src/engine/shipped-catalog.json lists fetched from it and checked against
# the SHA-256 it gives. `just dev-bump-emulator` moves the
# manifest (scripts/ship-catalog.sh), after checking the publish-catalog
# workflow's attestation of it. The output holds one folder, <release>/, as the
# engine reads catalogs; `just dev-catalog-install` links it at src/engine/catalogs.
{
  lib,
  fetchurl,
  runCommand,
}:

let
  manifest = lib.importJSON ../src/engine/shipped-catalog.json;
  pinned = (lib.importJSON ../src/engine/release.json).release;
  # It goes into a shell command and a URL: only a release.
  release =
    assert lib.assertMsg (
      builtins.match "[0-9]+\\.[0-9]+\\.[0-9]+" pinned != null
    ) "release.json names ${pinned}, which isn't a release";
    pinned;

  # The names go into a shell command and a URL: only a catalog's own.
  fetchFile =
    name: sha256:
    assert lib.assertMsg (
      builtins.match "[a-z0-9-]+\\.json(\\.gz)?" name != null
    ) "shipped-catalog.json lists ${name}, which isn't a catalog file";
    fetchurl {
      url = "https://github.com/AndrewFarber/aws-emulator-ui/releases/download/catalog-${release}/${name}";
      inherit name sha256;
    };
in
# Copies, not links: the .deb may not point into /nix/store.
runCommand "aws-emulator-catalog-${release}" { } ''
  mkdir -p $out/${release}
  ${lib.concatStrings (
    lib.mapAttrsToList (name: sha256: ''
      cp ${fetchFile name sha256} $out/${release}/${name}
    '') manifest.files
  )}
''
