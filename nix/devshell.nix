{
  pkgs,
  aws-emulator, # null where AWS ships no native build (macOS)
  aws-cdk,
}:

let
  # `slipwork` built from the working tree on every call. Go's build cache makes
  # this near-instant when nothing changed, so the shell always runs your
  # current code. (The packaged binary is `nix build .#slipwork`.)
  slipwork-dev = pkgs.writeShellScriptBin "slipwork" ''
    set -euo pipefail
    root="$(git rev-parse --show-toplevel)"
    bin="$root/.slipwork/bin/slipwork"
    (cd "$root" && go build -o "$bin" ./src/cli)
    exec "$bin" "$@"
  '';
in
pkgs.mkShell {
  packages =
    pkgs.lib.optional (aws-emulator != null) aws-emulator
    ++ [
      # The official CDK CLI deploys CDK apps through the emulator's CloudFormation
      aws-cdk

      # Go backend
      pkgs.go
      pkgs.gopls
      pkgs.delve
      pkgs.golangci-lint
      slipwork-dev

      # CDK apps: jsii (behind every non-TypeScript CDK library) runs on Node;
      # Python apps manage their own .venv with uv, from a hash-pinned uv.lock.
      # Node also builds the web UI (src/frontend).
      pkgs.nodejs_22
      pkgs.uv

      # Web UI: formatter and linter for TypeScript, JSON and CSS
      pkgs.biome

      # Desktop app: nixpkgs' Electron, the version src/desktop pins (npm's
      # prebuilt binary doesn't run on NixOS)
      pkgs.electron

      # Poking at the emulator; scripts and the dev wrapper need curl and git
      pkgs.awscli2
      pkgs.jq
      pkgs.curl
      pkgs.git
      pkgs.gnupg # signature check in scripts/update-aws-emulator.sh

      # Task runner, formatters and linters (see justfile)
      pkgs.just
      pkgs.nixfmt
      pkgs.statix
      pkgs.deadnix
      pkgs.ruff
      pkgs.shellcheck
      pkgs.shfmt
      pkgs.taplo
      pkgs.typos
    ]
    # A virtual display for `just smoke-desktop` (Linux; macOS needs none).
    ++ pkgs.lib.optional pkgs.stdenv.hostPlatform.isLinux pkgs.xvfb-run;

  env = {
    CGO_ENABLED = "0";
    EMULATOR_TELEMETRY = "off";
    CDK_DISABLE_CLI_TELEMETRY = "true";
    UV_PYTHON = "${pkgs.python3}/bin/python3";
    UV_PYTHON_DOWNLOADS = "never";
  };
}
