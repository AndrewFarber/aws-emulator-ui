{
  pkgs,
  aws-emulator, # null where AWS ships no native build (macOS)
  aws-cdk,
}:

pkgs.mkShell {
  packages =
    pkgs.lib.optional (aws-emulator != null) aws-emulator
    ++ [
      # The official CDK CLI synthesizes e2e's sample app (Slipwork itself never
      # synthesizes; it deploys through the CDK's toolkit library)
      aws-cdk

      # CDK apps: jsii (behind every non-TypeScript CDK library) runs on Node;
      # Python apps manage their own .venv with uv, from a hash-pinned uv.lock.
      # Node also runs the engine's tests and builds the UI and the desktop app.
      pkgs.nodejs_22
      pkgs.uv

      # Web UI: formatter and linter for TypeScript, JSON and CSS
      pkgs.biome

      # Desktop app: nixpkgs' Electron, the version src/desktop pins (npm's
      # prebuilt binary doesn't run on NixOS)
      pkgs.electron

      # Poking at the emulator (and e2e's checks); scripts need curl and git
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
      pkgs.pyright # type-checks the CDK example
      pkgs.actionlint # GitHub workflows: syntax, expressions, shellcheck on run steps
      pkgs.zizmor # GitHub workflows: security (injection, credentials, pinning)
      pkgs.shellcheck
      pkgs.shfmt
      pkgs.taplo
      pkgs.typos
    ]
    # A virtual display for `just smoke-desktop` (Linux; macOS needs none).
    ++ pkgs.lib.optional pkgs.stdenv.hostPlatform.isLinux pkgs.xvfb-run;

  env = {
    EMULATOR_TELEMETRY = "off";
    CDK_DISABLE_CLI_TELEMETRY = "true";
    UV_PYTHON = "${pkgs.python3}/bin/python3";
    UV_PYTHON_DOWNLOADS = "never";
  };
}
