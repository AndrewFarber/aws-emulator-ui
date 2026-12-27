{
  pkgs,
  aws-emulator,
  aws-cdk-cli, # the CDK CLI, from the flake input aws-cdk-cli (github:AndrewFarber/aws-cdk-cli-nix)
}:

pkgs.mkShell {
  packages =
    pkgs.lib.optional (aws-emulator != null) aws-emulator
    ++ [
      # The official CDK CLI (AWS's npm bundle, on a Node
      # of its own kept off PATH) synthesizes the CDK deployment test's sample
      # app. AWS Emulator UI itself never synthesizes; it deploys through the
      # CDK's toolkit library
      aws-cdk-cli

      # CDK apps: jsii (behind every non-TypeScript CDK library) runs on Node;
      # Python apps manage their own .venv with uv, from a hash-pinned uv.lock.
      # Node also runs the engine's tests and builds the UI and the desktop app.
      pkgs.nodejs_22
      pkgs.uv

      # TypeScript (the engine, the frontend, the desktop app): formatter and
      # linter, also for JSON and CSS
      pkgs.biome

      # Desktop app: nixpkgs' Electron, the version src/desktop pins (npm's
      # prebuilt binary doesn't run on NixOS)
      pkgs.electron

      # Poking at the emulator (and the CDK deployment test's checks); scripts need curl and git
      pkgs.awscli2
      pkgs.jq
      pkgs.curl
      pkgs.git

      # scripts/just/dev-bump-emulator.sh: AWS's signature on each .deb (gpgv) and
      # its control fields (dpkg-deb)
      pkgs.gnupg
      pkgs.dpkg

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
    # A virtual display for `just test-smoke` (Linux; macOS needs none).
    ++ pkgs.lib.optional pkgs.stdenv.hostPlatform.isLinux pkgs.xvfb-run;

  env = {
    EMULATOR_TELEMETRY = "off";
    CDK_DISABLE_CLI_TELEMETRY = "true";
    UV_PYTHON = "${pkgs.python3}/bin/python3";
    UV_PYTHON_DOWNLOADS = "never";
  };
}
