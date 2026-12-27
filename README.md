<div align="center">

<img src="src/desktop/assets/app-icon.png" alt="" width="96">

# AWS Emulator UI

**A desktop app for [AWS Emulator](https://github.com/aws/aws-emulator): explore its services,
call any operation, and deploy your [CDK](https://github.com/aws/aws-cdk) apps onto it.**

[![build](https://github.com/AndrewFarber/aws-emulator-ui/actions/workflows/build.yml/badge.svg)](https://github.com/AndrewFarber/aws-emulator-ui/actions/workflows/build.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Nix flake](https://img.shields.io/badge/nix-flake-5277C3?logo=nixos&logoColor=white)](flake.nix)
![Linux x86_64 | aarch64](https://img.shields.io/badge/linux-x86__64%20%7C%20aarch64-informational?logo=linux&logoColor=white)
![macOS | Windows: preview](https://img.shields.io/badge/macOS%20%7C%20Windows-preview-lightgrey)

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
> Early days (0.0.2): AWS Emulator UI supports one AWS Emulator release, and is developed and
> tested on x86_64 Linux. The macOS and Windows packages are built and launched in CI.

## Install

A new version comes out weekly when anything changed and CI passed: each
[GitHub release](https://github.com/AndrewFarber/aws-emulator-ui/releases) named
`app-<version>-emulator-<release>` holds one version of the app and the AWS Emulator release whose
catalog it ships: the packages a nightly build made and launched, each on its own architecture.
`gh attestation verify <file> -R AndrewFarber/aws-emulator-ui` checks that a package was built by
this repository's build workflow, and each release's `SHA256SUMS` lists their SHA-256s.

AWS ships `aws-emulator` natively for Linux only (x86_64, arm64), so on Windows and macOS the app
runs it in Docker (see [Instances](#instances)).

### Windows (preview)

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and start it. Then
download `aws-emulator-ui_windows_x64.exe` from the
[latest release](https://github.com/AndrewFarber/aws-emulator-ui/releases/latest)
(`aws-emulator-ui_windows_arm64.exe` on Arm) and run it. It installs for you alone, with no admin
rights, and adds a Start menu entry.

The installer isn't signed yet: choose **More info → Run anyway** when SmartScreen stops it.

### macOS (preview)

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and start it. Then
download `aws-emulator-ui_macos_arm64.dmg` (Apple silicon) or `aws-emulator-ui_macos_x64.dmg`
(Intel) from the [latest release](https://github.com/AndrewFarber/aws-emulator-ui/releases/latest),
open it and drag the app to Applications.

The app isn't signed yet: the first time, open it from **System Settings → Privacy & Security →
Open Anyway**, or run `xattr -dr com.apple.quarantine "/Applications/AWS Emulator UI.app"`.

### Linux (.deb)

On Debian or Ubuntu, install the latest `.deb` (use `arm64` in place of `amd64` on ARM):

```sh
curl -LO https://github.com/AndrewFarber/aws-emulator-ui/releases/latest/download/aws-emulator-ui_amd64.deb
sudo apt install ./aws-emulator-ui_amd64.deb   # then AWS Emulator UI in the app menu,
aws-emulator-ui                                # or from a terminal
```

It installs to `/usr/lib/aws-emulator-ui`, with Electron's official build, and on Ubuntu 23.10 and
later an AppArmor profile (`/etc/apparmor.d/aws-emulator-ui`) that lets Chromium's sandbox run.
`sudo apt remove aws-emulator-ui` removes both.

To build the `.deb` yourself instead, on Debian or Ubuntu with Node 22, from a clone of this
repository: `scripts/package-desktop.sh linux .aws-emulator-ui/packages`, then
`sudo apt install ./.aws-emulator-ui/packages/aws-emulator-ui_*.deb`.

### Nix

On Linux (x86_64, aarch64):

```sh
nix run github:AndrewFarber/aws-emulator-ui              # try it
nix profile install github:AndrewFarber/aws-emulator-ui  # install it
```

### AWS Emulator on Linux

On Linux, AWS Emulator UI starts the `aws-emulator` on your PATH, whichever release that is
(install it from [AWS's releases](https://github.com/aws/aws-emulator/releases)), or runs the
release it supports in Docker. Started from the app menu, it sees your desktop session's PATH, not
your shell's: put `aws-emulator` somewhere like `/usr/local/bin` or `~/.local/bin`, not on a PATH
set only in `.bashrc` or `.zshrc`.

### The release it supports

AWS Emulator UI ships the catalog of one release: the one `src/engine/release.json` names
(`src/engine/shipped-catalog.json` lists its catalog's files by SHA-256), and can download other releases' (see
[What a release covers](#what-a-release-covers)).

## Instances

An instance is one running copy of AWS Emulator. Each writes its endpoint, keys and CA to a run
folder, `~/.aws/emulator/<port>`, which is how AWS Emulator UI finds it.

The app starts an instance on a port you pick, and finds the ones already running. When you
start one, you choose how it runs:

- **as a process**: the `aws-emulator` on your PATH (Linux only);
- **in a container**: in Docker, from an image the app builds on first use from the AWS Emulator
  release it supports (AWS's `.deb`, checked by its SHA-256). The first build downloads about
  300 MB and takes minutes. The container publishes its ports on 127.0.0.1 only, mounts only the
  instance's run folder, and never gets the Docker socket.

It stops only the instances it started (managed), when you stop them or quit, and even if the app
crashes or is killed. An instance started any other way, such as `aws-emulator -p 9297` in a
terminal or a container the app didn't start, is external: AWS Emulator UI uses it but never stops
it, and never deploys onto it. It won't start one on a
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

Every night, CI publishes the catalog of the newest LTS release AWS lists, extracted from the
release's source, once as a GitHub release of this repository (`catalog-<release>`), with a
Sigstore attestation of its manifest, and never changes it, so every version of the app reads
every catalog. Each new version of the app ships one of these catalogs, which moves with the
release the app supports in one pull request (`just dev-bump-emulator` moves both to the newest
published catalog; `src/engine/shipped-catalog.json` lists the catalog's files by SHA-256), and the build
fetches each file by its SHA-256. When a managed instance runs a release whose catalog the app
lacks, the Catalog page offers to download it. The app keeps it only when the attestation shows CI's `publish-catalog`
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
just verify           # lints and unit tests, while working
just check            # what CI checks on every change: lints, unit tests, smoke and CDK deployment tests, the Nix build
just run              # build and run the desktop app from the working tree
just run-vite         # the same, with hot reload for the UI
just test-smoke       # drive the desktop app end to end under a virtual display
just test-cdk-deployment  # deploy, verify and delete its sample CDK app on a fresh emulator
just test-nix-run     # build the flake's package (what `nix run` builds) and check it starts
just dev-bump-emulator    # move to the newest emulator release with a published catalog
```

[CLAUDE.md](CLAUDE.md) describes the layout, conventions and gotchas, and
[docs/ontology.md](docs/ontology.md) defines the terms and rules every part of AWS Emulator UI uses.

## License

[MIT](LICENSE)
