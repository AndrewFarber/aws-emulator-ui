# Slipwork

Run [AWS Emulator](https://github.com/aws/aws-emulator) locally, see what it can do, and deploy
your [CDK](https://github.com/aws/aws-cdk) apps into it with the official CDK CLI.

Slipwork comes as two tools on one Go engine:

- **`slipwork`**, a command line for developers and scripts: run an emulator instance, list the
  instances on your machine, see what each release covers, call any operation, and prepare CDK
  apps for deploying.
- **The desktop app** (Electron), which starts and stops instances, shows their logs, shows what a
  release covers and calls any operation through a form built from its schema, and works with S3:
  create and delete buckets, upload, download and delete objects, and edit every bucket setting
  the emulator implements; and with SQS: create, purge and delete queues, send messages, and
  receive and delete them as a consumer would.

> [!NOTE]
> Early days: S3 and SQS are the services Slipwork knows so far, and the app's UI is built on a
> beta UI SDK.

## Install

The repository is private, so build from a clone. With Nix:

```sh
nix build .#slipwork           # ./result/bin/slipwork (and slipwork-engine)
nix build .#slipwork-desktop   # ./result/bin/slipwork-desktop (Linux)
nix profile install .#slipwork .#slipwork-desktop
```

On Linux, both bring AWS Emulator along, for `slipwork start` and the app to run. An
`aws-emulator` of your own on PATH takes precedence.

With Go 1.27 or later, for the command line only:

```sh
go build -o slipwork ./src/cli
```

AWS ships `aws-emulator` natively for Linux (x86_64, arm64) only. On macOS, run the emulator
yourself (in Docker); Slipwork finds it from its run folder.

## Instances

An instance is one running copy of AWS Emulator. Each writes its endpoint, keys and CA to a run
folder, `~/.aws/emulator/<port>`, which is how Slipwork finds it.

```sh
slipwork start --port 9297     # run one in the foreground; Ctrl-C stops it
slipwork instances             # list the instances on this machine (--json for scripts)
```

Slipwork stops only the instances it started (managed). An instance started any other way, such as
`aws-emulator -p 9297` in a terminal or `slipwork start` in another one, is external: Slipwork uses
it but never stops it. It also refuses to start one on a port that's in use. An instance keeps
everything in memory, so stopping it loses its state.

## What a release covers

Each AWS Emulator release ships its own models, and Slipwork knows how well that release covers
each operation, from the release's own source:

```sh
slipwork services                    # each service's operations, counted by level
slipwork describe s3                 # every S3 operation, with its level, tests and open issues
slipwork describe s3 PutBucketCors   # one operation: notes, issues, docs and input members
```

| Level   | Meaning |
| ------- | ------- |
| works   | Implemented, with no known issue open in this release |
| partial | Implemented, with a known issue open; or an instance refused one of its inputs with 501 |
| none    | A stub that answers 501, or not wired at all |

The counts of fidelity tests come from the emulator's
[evaluation suite](https://github.com/aws/aws-emulator-evaluation-suite); its results per release
aren't published, so no level says "verified" yet. A 501 seen at runtime lowers a level, never
raises it. An instance Slipwork didn't start can't report its release, so it's assumed to be the
newest release Slipwork has a catalog for, and shown as assumed.

## Call any operation

```sh
slipwork call s3 CreateBucket '{"Bucket": "demo"}'
slipwork call s3 ListBuckets
slipwork call s3 PutBucketTagging @tagging.json      # input from a file; - reads stdin
slipwork call --instance 9300 s3 ListBuckets          # pick an instance by port or ID
```

The input and output are the operation's own members as JSON; a union is an object with one
member, such as `"Filter": {"Prefix": "logs/"}`. Without `--instance` (or `$SLIPWORK_INSTANCE`),
`call` uses the only running instance. Operations that stream a body, such as S3's `PutObject`
and `GetObject`, can't be called this way; use the app for files.

Exit codes: 0 success, 1 error, 2 bad usage, 3 the instance doesn't implement the operation (it
answered 501).

## The desktop app

```sh
slipwork-desktop
```

It finds the instances already running and can start new ones on a port you pick. The pages work on
one instance at a time, chosen on the Instances page. Instances the app starts stop when you stop
them or quit the app, even if it crashes; it never stops one it didn't start.

A bucket's Settings page edits its configuration: policy, public access block, ownership, ACL,
versioning, encryption, lifecycle, replication, Object Lock, CORS, website, notifications, logging,
tags, and its analytics, inventory, metrics and Intelligent-Tiering configurations. Each setting
shows how well the release covers its operations.

The Services page shows what the instance's release covers. Open a service to see each operation's
level, notes, open issues and AWS's documentation, and call it with a form built from its input
schema, or with the input typed as JSON.

## Deploy a CDK app into the emulator

Start an instance:

```sh
slipwork start --port 9297
```

In another shell, from your CDK app:

```sh
cdk synth --quiet --output synth.out
slipwork cdk check synth.out          # what the emulator's release doesn't fully cover
slipwork cdk strip synth.out cdk.stripped

# Point the AWS and CDK CLIs at the emulator, never at real AWS.
run=~/.aws/emulator/9297
unset AWS_PROFILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_REGION AWS_DEFAULT_REGION
export AWS_CONFIG_FILE=$run/config AWS_SHARED_CREDENTIALS_FILE=$run/emulator_credentials
export NODE_EXTRA_CA_CERTS=$run/ca.pem   # the CDK CLI ignores ca_bundle in the config

cdk bootstrap "aws://$(aws sts get-caller-identity --query Account --output text)/$(aws configure get region)" --app cdk.stripped
cdk deploy --app cdk.stripped
```

`slipwork cdk check` lists every resource in the app against the release's own CloudFormation:
custom resources first (they depend on their providers, and the release has known issues open
about them), then resources it accepts but doesn't create, then resource types with known issues
open. It exits 3 when anything isn't fully covered.

`slipwork cdk strip` copies a synthesized `cdk.out` without its custom resources (`Custom::*`,
`AWS::CloudFormation::CustomResource`), which the emulator can't run yet: its CloudFormation either
times out on them or skips them while reporting success. What `strip` does, and when it refuses:

- Resources' `DependsOn` on a stripped resource are removed. Stack Outputs that use one are
  dropped with a warning, following nested stacks into their parents.
- It fails and writes nothing if another resource still uses a stripped resource's value
  (`Ref`, `Fn::GetAtt`, `Fn::Sub`, directly or through a nested stack's Output), or if a dropped
  Output is exported. Keep the custom resource behind it with `--keep <LogicalId>` (repeatable).
- It replaces the destination only if it is empty or was made by `slipwork cdk strip` earlier.

The Lambda functions behind the stripped resources still deploy; nothing invokes them. Whatever
those custom resources would have done (seed data, copy files to S3, …) is up to you.

## Develop

Everything comes from the Nix dev shell (`direnv allow`, or `nix develop`); recipes are in the
`justfile`:

```sh
just check            # formatting, lints, unit tests, flake evaluation (what CI runs)
just desktop          # build and run the desktop app from the working tree
just dev-desktop      # the same, with hot reload for the UI
just smoke-desktop    # drive the desktop app end to end under a virtual display
just e2e              # deploy, verify and destroy examples/python-cdk in a fresh emulator
just catalog          # extract the pinned emulator release's catalog from its source
```

[CLAUDE.md](CLAUDE.md) describes the layout, conventions and gotchas, and
[docs/ontology.md](docs/ontology.md) defines the terms and rules every part of Slipwork uses.

## License

[MIT](LICENSE)
