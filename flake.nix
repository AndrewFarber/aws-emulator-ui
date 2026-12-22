{
  description = "AWS Emulator UI: run AWS Emulator locally, see what it can do, and deploy CDK apps onto it";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    # AWS Emulator, packaged from AWS's signed Linux builds. AWS Emulator UI doesn't
    # ship it: people install it themselves. The dev shell, the tests and CI
    # use this one; `nix flake update` moves it with nixpkgs.
    aws-emulator = {
      url = "github:AndrewFarber/aws-emulator-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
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
          aws-cdk = pkgs.callPackage ./nix/aws-cdk.nix { };
          # The catalog the app ships, fetched from its GitHub release by the
          # hashes in src/engine/shipped-catalog.json.
          catalog = pkgs.callPackage ./nix/catalog.nix { };
        }
        # The desktop app: nixpkgs' Electron around the UI, with the engine. It
        # starts the aws-emulator it finds on PATH.
        // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          aws-emulator-ui = pkgs.callPackage ./nix/aws-emulator-ui.nix {
            inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) catalog;
          };
          # The .deb (amd64 and arm64), for Debian and Ubuntu without Nix.
          aws-emulator-ui-deb = pkgs.callPackage ./nix/aws-emulator-ui-deb.nix {
            inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) aws-emulator-ui;
          };
          default = self.packages.${pkgs.stdenv.hostPlatform.system}.aws-emulator-ui;
        }
      );

      devShells = forAllSystems (pkgs: {
        default = import ./nix/devshell.nix {
          inherit pkgs;
          inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) aws-cdk;
          # AWS ships the emulator for Linux only (amd64, arm64).
          aws-emulator = aws-emulator.packages.${pkgs.stdenv.hostPlatform.system}.aws-emulator or null;
        };
      });
    };
}
