{
  description = "slipwork: run AWS Emulator locally and prepare CDK apps to deploy into it";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      inherit (nixpkgs) lib;

      # x86_64-darwin is dropped by nixpkgs from 26.11; Intel Mac users can
      # still `go build` slipwork from a clone.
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
          # `slipwork start` runs this emulator when it isn't on PATH (Linux only).
          slipwork = pkgs.callPackage ./nix/slipwork.nix {
            aws-emulator =
              if lib.meta.availableOn pkgs.stdenv.hostPlatform aws-emulator then aws-emulator else null;
          };
          aws-cdk = pkgs.callPackage ./nix/aws-cdk.nix { };
          default = self.packages.${pkgs.stdenv.hostPlatform.system}.slipwork;
        }
        # AWS ships the emulator for Linux only (amd64, arm64); on macOS it
        # runs in Docker.
        // lib.optionalAttrs (lib.meta.availableOn pkgs.stdenv.hostPlatform aws-emulator) {
          inherit aws-emulator;
        }
        # The desktop app: nixpkgs' Electron around the UI, with the engine.
        // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          slipwork-desktop = pkgs.callPackage ./nix/slipwork-desktop.nix {
            inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) slipwork;
          };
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
