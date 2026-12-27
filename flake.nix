{
  description = "AWS Emulator UI: run AWS Emulator locally, see what it can do, and deploy CDK apps onto it";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    # The AWS CDK CLI (`cdk`), AWS's npm bundle packaged for Nix and updated
    # daily; update-lock.yml moves it with nixpkgs. Built against this
    # nixpkgs, not one of its own.
    aws-cdk-cli = {
      url = "github:AndrewFarber/aws-cdk-cli-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # AWS Emulator, AWS's signed .deb packaged for Nix. nix/aws-emulator.nix
    # builds it at the release src/engine/release.json names, so moving this
    # input changes how it's packaged, never which release the dev shell runs.
    aws-emulator = {
      url = "github:AndrewFarber/aws-emulator-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      aws-cdk-cli,
      aws-emulator,
    }:
    let
      inherit (nixpkgs) lib;

      # x86_64-darwin is dropped by nixpkgs from 26.11.
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      forAllSystems = f: lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      packages = forAllSystems (
        pkgs:
        {
          # The catalog the app ships: src/engine/release.json's release,
          # fetched from its GitHub release by the hashes in
          # src/engine/shipped-catalog.json.
          catalog = pkgs.callPackage ./nix/catalog.nix { };
        }
        # The desktop app: nixpkgs' Electron around the UI, with the engine. It
        # starts the aws-emulator it finds on PATH.
        // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          aws-emulator-ui = pkgs.callPackage ./nix/aws-emulator-ui.nix {
            inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) catalog;
          };
          default = self.packages.${pkgs.stdenv.hostPlatform.system}.aws-emulator-ui;
        }
      );

      devShells = forAllSystems (pkgs: {
        default = import ./nix/devshell.nix {
          inherit pkgs;
          aws-cdk-cli = aws-cdk-cli.packages.${pkgs.stdenv.hostPlatform.system}.default;
          # AWS Emulator, from AWS's signed Linux builds (amd64, arm64), at the
          # release src/engine/release.json names. AWS Emulator UI
          # doesn't ship it: people install it themselves. The dev shell, the
          # tests and CI use this one. None on macOS.
          aws-emulator =
            if pkgs.stdenv.hostPlatform.isLinux then
              pkgs.callPackage ./nix/aws-emulator.nix {
                inherit (aws-emulator.packages.${pkgs.stdenv.hostPlatform.system}) aws-emulator;
              }
            else
              null;
        };
      });
    };
}
