{
  description = "slipwork: run AWS Emulator locally, see what it can do, and deploy CDK apps onto it";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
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
        let
          aws-emulator = pkgs.callPackage ./nix/aws-emulator.nix { };
        in
        {
          aws-cdk = pkgs.callPackage ./nix/aws-cdk.nix { };
        }
        # AWS ships the emulator for Linux only (amd64, arm64); on macOS it
        # runs in Docker.
        // lib.optionalAttrs (lib.meta.availableOn pkgs.stdenv.hostPlatform aws-emulator) {
          inherit aws-emulator;
        }
        # The desktop app: nixpkgs' Electron around the UI, with the engine.
        // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          slipwork-desktop = pkgs.callPackage ./nix/slipwork-desktop.nix {
            aws-emulator =
              if lib.meta.availableOn pkgs.stdenv.hostPlatform aws-emulator then aws-emulator else null;
          };
          default = self.packages.${pkgs.stdenv.hostPlatform.system}.slipwork-desktop;
        }
      );

      devShells = forAllSystems (pkgs: {
        default = import ./nix/devshell.nix {
          inherit pkgs;
          inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) aws-cdk;
          aws-emulator = self.packages.${pkgs.stdenv.hostPlatform.system}.aws-emulator or null;
        };
      });
    };
}
