# Slipwork

Run [AWS Emulator](https://github.com/aws/aws-emulator) locally and deploy your
[CDK](https://github.com/aws/aws-cdk) apps into it with the official CDK CLI.

- **`slipwork cdk strip`** copies a synthesized `cdk.out` without its custom resources
  (`Custom::*`, `AWS::CloudFormation::CustomResource`), which the emulator can't run yet. You then
  deploy the copy with `cdk deploy`. Its CloudFormation either times out on custom resources or
  skips them while reporting success.
- **`slipwork ui`** is a local web UI that starts, stops and shows the emulator (with its live log)
  and browses S3: create and delete buckets, upload, download and delete objects.

> [!NOTE]
> Early days: S3 is the only service in the UI so far, and the UI is built on a beta UI SDK.

## Install

The repository is private, so build from a clone. With Nix (Linux and macOS); on Linux, this
also brings the emulator for `slipwork ui` to start:

```sh
nix build .#slipwork        # ./result/bin/slipwork
nix profile install .#slipwork
```

With Go 1.27 or later. This build has no web UI embedded unless you run `just build-web` first;
otherwise `slipwork ui` says how to build it:

```sh
go build -o slipwork ./cmd/slipwork
```

AWS ships `aws-emulator` natively for Linux (x86_64, arm64) only. On macOS, run the emulator
yourself (in Docker), and point slipwork at its port.

## Deploy a CDK app into the emulator

Start an emulator (or use `slipwork ui --start-emulator`, below). It writes its endpoint, keys and CA
to `~/.aws/emulator/<port>`:

```sh
aws-emulator -p 9297 --telemetry off
```

In another shell, from your CDK app:

```sh
cdk synth --quiet --output synth.out
slipwork cdk strip synth.out cdk.stripped

# Point the AWS and CDK CLIs at the emulator, never at real AWS.
run=~/.aws/emulator/9297
unset AWS_PROFILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_REGION AWS_DEFAULT_REGION
export AWS_CONFIG_FILE=$run/config AWS_SHARED_CREDENTIALS_FILE=$run/emulator_credentials
export NODE_EXTRA_CA_CERTS=$run/ca.pem   # the CDK CLI ignores ca_bundle in the config

cdk bootstrap "aws://$(aws sts get-caller-identity --query Account --output text)/$(aws configure get region)" --app cdk.stripped
cdk deploy --app cdk.stripped
```

What `strip` does, and when it refuses:

- Resources' `DependsOn` on a stripped resource are removed. Stack Outputs that use one are
  dropped with a warning, following nested stacks into their parents.
- It fails and writes nothing if another resource still uses a stripped resource's value
  (`Ref`, `Fn::GetAtt`, `Fn::Sub`, directly or through a nested stack's Output), or if a dropped
  Output is exported. Keep the custom resource behind it with `--keep <LogicalId>` (repeatable).
- It replaces the destination only if it is empty or was made by `slipwork cdk strip` earlier.

The Lambda functions behind the stripped resources still deploy; nothing invokes them. Whatever
those custom resources would have done (seed data, copy files to S3, …) is up to you.

## Web UI

```sh
slipwork ui                       # http://127.0.0.1:9296, for the emulator on port 9297
slipwork ui --start-emulator      # and start one, tied to slipwork ui
slipwork ui --emulator-port 9300  # another emulator
```

The UI listens on 127.0.0.1 only, and refuses requests that name another host or come from another
site. An emulator it starts stops when `slipwork ui` exits (on Linux, even if it is killed). It never
stops one it didn't start. The emulator keeps everything in memory, so stopping it loses its state.

## Develop

Everything comes from the Nix dev shell (`direnv allow`, or `nix develop`); recipes are in the
`justfile`:

```sh
just check      # formatting, lints, unit tests, flake evaluation (what CI runs)
just dev-web    # API plus Vite with hot reload
just e2e        # deploy, verify and destroy examples/python-cdk in a fresh emulator
```

[CLAUDE.md](CLAUDE.md) describes the layout, conventions and gotchas.

## License

[MIT](LICENSE)
