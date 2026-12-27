# The catalog the app ships: the published GitHub release catalog-<release>
# that src/engine/shipped-catalog.json names, each file fetched from it and
# checked against the SHA-256 the manifest gives it. `just dev-bump-emulator` moves the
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
  release =
    assert lib.assertMsg (
      builtins.match "[0-9]+\\.[0-9]+\\.[0-9]+" manifest.release != null
    ) "shipped-catalog.json names ${manifest.release}, which isn't a release";
    manifest.release;

  # The names go into a shell command and a URL: only a catalog's own.
  fetchFile =
    name: sha256:
    assert lib.assertMsg (
      builtins.match "[a-z0-9-]+\\.json(\\.gz)?" name != null
    ) "shipped-catalog.json names ${name}, which isn't a catalog file";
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
