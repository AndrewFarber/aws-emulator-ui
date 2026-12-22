{
  lib,
  stdenvNoCC,
  fetchurl,
  makeWrapper,
  nodejs_22,
}:

# The official AWS CDK CLI (`cdk`) from its published npm tarball. The package
# is bundled and has no npm dependencies, so there is no lockfile to keep.
#
# nixpkgs' aws-cdk-cli lags behind aws-cdk-lib: a CLI older than the library's
# cloud-assembly schema refuses to read cdk.out. Keep `version` at least as
# new as the one aws-cdk-lib in examples/python-cdk/uv.lock asks for. To
# update: bump `version` and copy `dist.integrity` from
#   https://registry.npmjs.org/aws-cdk/<version>
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "aws-cdk";
  version = "2.1149.0";

  src = fetchurl {
    url = "https://registry.npmjs.org/aws-cdk/-/aws-cdk-${finalAttrs.version}.tgz";
    hash = "sha512-Cj6iGj/lVCf8iSFNZeSjpTbh42yO1uINg9pSYcBJ3wfTwWRk0xQGu2YAi/iON+RWEWGJlJNT+TNewBx05Wd9Sw==";
  };
  sourceRoot = "package";

  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall
    mkdir -p $out/lib/node_modules/aws-cdk
    cp -r . $out/lib/node_modules/aws-cdk
    makeWrapper ${lib.getExe nodejs_22} $out/bin/cdk \
      --add-flags $out/lib/node_modules/aws-cdk/bin/cdk
    runHook postInstall
  '';

  doInstallCheck = true;
  installCheckPhase = ''
    runHook preInstallCheck
    HOME=$TMPDIR $out/bin/cdk --version | grep -q '^${finalAttrs.version} '
    runHook postInstallCheck
  '';

  meta = {
    description = "AWS CDK command-line interface";
    homepage = "https://github.com/aws/aws-cdk-cli";
    license = lib.licenses.asl20;
    mainProgram = "cdk";
  };
})
