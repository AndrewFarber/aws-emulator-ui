<div align="center">

<img src="src/desktop/assets/app-icon.png" alt="" width="96">

# AWS Emulator UI

**A desktop app for [AWS Emulator](https://github.com/aws/aws-emulator): explore its services,
call any operation, and deploy your [CDK](https://github.com/aws/aws-cdk) apps onto it.**

[![build](https://github.com/AndrewFarber/aws-emulator-ui/actions/workflows/build.yml/badge.svg)](https://github.com/AndrewFarber/aws-emulator-ui/actions/workflows/build.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Nix flake](https://img.shields.io/badge/nix-flake-5277C3?logo=nixos&logoColor=white)](flake.nix)
![Linux x86_64 | aarch64](https://img.shields.io/badge/linux-x86__64%20%7C%20aarch64-informational?logo=linux&logoColor=white)

</div>

AWS Emulator UI brings the AWS console experience to your local emulator. Start and stop
instances, explore every service, call any operation and deploy your CDK apps, all
from one desktop app, without touching real AWS.

### A console for every service

Browse and manage S3 buckets, DynamoDB tables, Lambda functions, SQS queues, CloudFormation
stacks and more, across every service the AWS Emulator ships.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/console-dark.png">
  <img src="docs/images/console-light.png" alt="DynamoDB's console, querying a table">
</picture>

### Call any operation the AWS Emulator supports

Pick an operation and fill in a form built from its input, or paste JSON, and see the answer
right away.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/call-dark.png">
  <img src="docs/images/call-light.png" alt="Calling S3's GetBucketTagging from a form built from its input">
</picture>

### Deploy your CDK apps

Choose your `cdk.out` and deploy it straight onto the emulator through the CDK's own toolkit,
bootstrapping and assets included.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/deploy-dark.png">
  <img src="docs/images/deploy-light.png" alt="Deploying a CDK assembly through the CDK's toolkit">
</picture>

### Know exactly what's supported

See every service's coverage at a glance, down to each operation, for the release you run.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/catalog-dark.png">
  <img src="docs/images/catalog-light.png" alt="The Catalog: each service's coverage at a glance">
</picture>

> [!NOTE]
> Early days (0.0.1): AWS Emulator UI supports one AWS Emulator release, and is tested on
> x86_64 Linux only.

## Install

With Nix, on Linux:

```sh
nix run github:AndrewFarber/aws-emulator-ui              # try it
nix profile install github:AndrewFarber/aws-emulator-ui  # install it
```

On Debian or Ubuntu without Nix, install the latest `.deb` (use `arm64` in place of `amd64` on
ARM):

```sh
curl -LO https://github.com/AndrewFarber/aws-emulator-ui/releases/latest/download/aws-emulator-ui_amd64.deb
sudo apt install ./aws-emulator-ui_amd64.deb   # then AWS Emulator UI in the app menu,
aws-emulator-ui                                # or from a terminal
```

`gh attestation verify aws-emulator-ui_amd64.deb -R AndrewFarber/aws-emulator-ui` checks that it
was built by this repository's release workflow. A new version comes out weekly when anything
changed and CI passed: each [GitHub release](https://github.com/AndrewFarber/aws-emulator-ui/releases)
named `app-<version>-emulator-<release>` holds one version of the app and the AWS Emulator
release whose catalog it ships. To build the `.deb`s yourself instead, run `just build-deb` on a
machine with Nix, from a clone of this repository (into `.aws-emulator-ui/deb/`), copy the one
you need over and, in the folder holding it, run
`sudo apt install ./aws-emulator-ui_*_"$(dpkg --print-architecture)".deb`.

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
release (`src/engine/shipped-catalog.json` names it), and can download other releases' (see
[What a release covers](#what-a-release-covers)).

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

An instance uses its own release's catalog when AWS Emulator UI has one. Otherwise it uses the
newest catalog the app has, and the app says that catalog is assumed. An external instance can't
report its release, so its catalog is always assumed.

For every release aws-emulator-nix has packaged, CI publishes a catalog once as a GitHub release of
this repository (`catalog-<release>`), with a Sigstore attestation of its manifest, and never
changes it, so every version of the app reads every catalog. Each new version of the app ships the
catalog of the release the dev shell runs: the weekly release points it there
(`src/engine/shipped-catalog.json`, the catalog's manifest), and the build fetches each file by
its SHA-256. When a managed instance runs a release whose catalog the app lacks, the Catalog page
offers to download it. The app keeps it only when the attestation shows CI's `publish-catalog`
workflow on `main` made it and every file matches. Downloaded catalogs live in the app's data folder
(`~/.config/aws-emulator-ui/catalogs` on Linux). A service of another release that the app has no
category for is listed under Other.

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
  the emulator can't run yet: its CloudFormation has been seen both failing on them and
  skipping them while reporting success;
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
just fetch-catalog    # fetch the shipped catalog's files (the tests and builds do it first)
just ship-catalog     # ship the published catalog of the dev shell's emulator release
just catalog          # extract the dev shell's emulator release's catalog, to try the extractor
```

[CLAUDE.md](CLAUDE.md) describes the layout, conventions and gotchas, and
[docs/ontology.md](docs/ontology.md) defines the terms and rules every part of AWS Emulator UI uses.

## License

[MIT](LICENSE)
