# AWS Emulator UI

Run [AWS Emulator](https://github.com/aws/aws-emulator) locally, see what each service holds, call
any operation, and deploy your [CDK](https://github.com/aws/aws-cdk) apps onto it.

AWS Emulator UI is a desktop app (Electron). It starts and stops emulator instances and shows their logs;
gives each of 34 services a console (S3, SQS, SNS, Lambda, IAM, CloudFormation, …), plus a generic
console for any service, built from its model; shows what the emulator's release implements; calls
any operation with a form built from its input; and deploys a CDK app's assembly (its `cdk.out`).

> [!NOTE]
> Early days: the app's UI is built on a beta UI SDK.

## Install

The repository is private, so build from a clone. With Nix, on Linux:

```sh
nix build .#aws-emulator-ui    # ./result/bin/aws-emulator-ui
nix profile install .#aws-emulator-ui
```

On Debian or Ubuntu without Nix, install the `.deb` (amd64 or arm64), which someone with Nix
builds from a clone (`just build-deb`, into `.aws-emulator-ui/deb/`):

```sh
sudo apt install ./aws-emulator-ui_0.0.1_amd64.deb    # then AWS Emulator UI in the app menu,
aws-emulator-ui                                       # or from a terminal
```

It installs to `/usr/lib/aws-emulator-ui`, with Electron's official build, and on Ubuntu 23.10 and
later an AppArmor profile (`/etc/apparmor.d/aws-emulator-ui`) that lets Chromium's sandbox run.
`sudo apt remove aws-emulator-ui` removes both. Started from the app menu, AWS Emulator UI sees your
desktop session's PATH, not your shell's: put `aws-emulator` somewhere like `/usr/local/bin` or
`~/.local/bin`, not on a PATH set only in `.bashrc` or `.zshrc`.

AWS Emulator UI doesn't bring AWS Emulator along: it starts the `aws-emulator` on your PATH, whichever
release that is. Install it from [AWS's releases](https://github.com/aws/aws-emulator/releases),
or with Nix from [aws-emulator-nix](https://github.com/AndrewFarber/aws-emulator-nix), which the
dev shell and CI use. AWS ships `aws-emulator` natively for Linux (x86_64, arm64) only.

AWS Emulator UI ships the catalog of one release: the one aws-emulator-nix packages, the newest LTS
release (`src/engine/catalogs/`). An instance of any other release uses that catalog, and the app
says it's assumed.

## Instances

An instance is one running copy of AWS Emulator. Each writes its endpoint, keys and CA to a run
folder, `~/.aws/emulator/<port>`, which is how AWS Emulator UI finds it.

The app starts an instance on a port you pick, and finds the ones already running. It stops only
the instances it started (managed), when you stop them or quit, and even if the app crashes or is
killed. An instance started any other way, such as `aws-emulator -p 9297` in a terminal, is
external: AWS Emulator UI uses it but never stops it, and never deploys onto it. It won't start one on a
port that's in use. An instance keeps everything in memory, so stopping it loses its state.

## What a release covers

Each AWS Emulator release ships its own models, and AWS Emulator UI reads from the release's own source
which operations it implements: an operation whose handler is a scaffolded stub (it answers 501),
or that isn't wired at all, is **not implemented**. The Catalog page counts them per service, and
marks them in each service's list of operations. Every other operation has code in the release,
which says nothing about whether it behaves like AWS, so the app leaves it unmarked.

Resource types work the same way: a type the release's CloudFormation accepts but creates nothing
for is **not created**.

An instance started elsewhere can't report its release, so it uses the newest catalog AWS Emulator UI
has, and the app says so.

## Call any operation

Open a service in the Catalog, pick an operation, and call it with a form built from its input
shape, or with the input as JSON. The input and output are the operation's own members, named as
AWS's model names them (CloudWatch Logs' are camelCase, such as `logGroupName`). Operations that
stream a body, such as S3's `PutObject`, can't be called this way; the S3 console uploads and
downloads files.

## Deploy a CDK app

Synthesize your app with the CDK CLI (AWS Emulator UI never runs your app's code), then open
CloudFormation's **Deploy** page and choose its assembly, the `cdk.out` folder. The page:

- lists the stack resources whose type the release doesn't create, and the custom resources, which
  the emulator can't run yet: its CloudFormation either times out on them or skips them while
  reporting success;
- strips the custom resources into a new folder you choose, leaving your assembly as it is. Stack
  resources' `DependsOn` on them are removed, and stack Outputs that read them are dropped. It
  refuses if another stack resource still uses one's value, or if a dropped Output is exported;
- deploys through the CDK's own toolkit: it bootstraps the instance if needed, publishes the
  assets and creates the stacks, asking first before it updates stacks that already exist.

A successful deploy doesn't prove every stack resource exists: the result names what to check in its own
service. The Lambda functions behind stripped custom resources still deploy; nothing invokes them,
so whatever they would have done (seed data, copy files to S3, …) is up to you.

## Develop

Everything comes from the Nix dev shell (`direnv allow`, or `nix develop`); recipes are in the
`justfile`:

```sh
just check            # formatting, lints, type-checks, engine tests, flake evaluation (what CI runs)
just desktop          # build and run the desktop app from the working tree
just dev-desktop      # the same, with hot reload for the UI
just smoke-desktop    # drive the desktop app end to end under a virtual display
just e2e              # deploy, verify and delete examples/python-cdk on a fresh emulator
just catalog          # extract the dev shell's emulator release's catalog from its source
```

[CLAUDE.md](CLAUDE.md) describes the layout, conventions and gotchas, and
[docs/ontology.md](docs/ontology.md) defines the terms and rules every part of AWS Emulator UI uses.

## License

[MIT](LICENSE)
