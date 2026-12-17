# Slipwork

Slipwork runs local AWS emulators and shows what they can do. It ships as a developer CLI
(`slipwork`: `instances`, `start`, `services`, `describe`, `call`, `cdk check`, `cdk strip`) and an
Electron desktop app, both built on
one Go engine; the app runs it as `slipwork-engine` and talks JSON-RPC over stdio. The services it
knows: S3, SQS, SNS, Secrets Manager, SSM (Parameter Store in the app), KMS, EventBridge,
CloudWatch Logs, X-Ray, CloudWatch (alarms and metrics), Route 53, IAM, STS, Cognito User Pools,
SES (v2), ECR, CloudTrail, Lambda, API Gateway v2 (HTTP APIs), ACM, WAF v2, CloudFront,
CloudFront KeyValueStore, RDS, EC2 (VPC networking in the app) and CloudFormation.
Adding one is a line in `extract.Folders`, a line in the invoker's `clients` (plus its SDK module,
asked for first, and the `vendorHash` bump), any new unions or document types in `unions.go` (a
test names them), `just catalog`, the service list in `catalogs_test.go`, and its own UI under
`src/frontend/src/features/<service>/` (routes in `router.tsx`, an entry in `service-views.ts`, a
step in the desktop smoke test); the engine's methods, the CLI and the app's catalog pages need no
change. The model loader finds a service's operations through its resources' lifecycle (`create`,
`read`, `list`, …) too, as Lambda's model binds most of them that way.

`slipwork cdk strip` copies a synthesized `cdk.out` without its custom resources, which the
emulator can't run yet, for deploying with the official CDK CLI (`cdk`) through the emulator's
CloudFormation. That CloudFormation has been seen both failing the deploy on a custom resource
timeout and skipping them silently while reporting success, so don't trust a green deploy.
`slipwork cdk check` reports what an app needs that the release doesn't fully cover, from the
catalog's resource types.

## Ontology (binding)

`docs/ontology.md` defines the terms, relationships, closed sets and rules for all new code,
protocol fields, UI copy and docs: cloud, product, driver, release, instance (managed or external),
service, operation, schema (input, output), coverage, observation, call. Read it before engine,
CLI or app work. Use its words, not synonyms (no "backend", "kind", "target", "capability").
If a change needs a concept or rule it doesn't have, stop and ask to change the ontology first.

## Writing code

- Consult `docs/ontology.md` before writing code.
- Ask before introducing a new domain term.
- Use the idiomatic patterns of the language you're writing in.
- For tactical design decisions, use an industry-standard pattern. When several standard
  patterns solve the same problem, ask which to use.
- Prefer a simple, explicit design over a complex, implicit one.
- Consider the security and performance implications of the code. When there's a meaningful
  trade-off, ask.
- One line of code does one thing. Code should be easy to read and interpret.
- Write in a style a beginner can follow, with the judgment of an expert.
- Keep design and naming consistent with the rest of the codebase, so it's easy to pick up.

## Layout

- Go module at the repo root (`github.com/AndrewFarber/slipwork`; the repo is private, so build
  from a clone, not `go install …@latest`); `go.mod` `ignore`s `examples/`, `src/desktop/` and `src/frontend/`
  - `src/cli/`: cobra commands only (`main` package; builds as `slipwork` with `-o`). Keep logic out of here.
  - `src/engine/`: the engine. The root package registers its methods and maps errors to the
    ontology's error kinds. Cloud-neutral core (ontology rule 13): `rpc/` (JSON-RPC 2.0 over
    stdio), `instance/` (products, instances, drivers, the registry), `invoke/` (the generic
    call), `catalog/` (catalogs, coverage, observations, the store: rules 5 to 9), `model/`
    (services, operations, schemas). Cloud- or product-specific:
    - `clouds/aws/`: the AWS connection (SDK config with endpoint, keys and CA)
    - `invoke/aws/`: calls any operation through the AWS SDK, plus S3 upload and download;
      `unions.go` lists each union's variants, since the SDK writes unions as interfaces
    - `model/smithy/`: reads a release's Smithy JSON (and its local additions) into `model`
    - `drivers/awsemulator/`: the AWS Emulator driver: run folder `~/.aws/emulator/<port>`,
      `Process` (runs one as a child, `process_<os>.go` per platform), discovery, and the
      embedded `catalogs/<version>/` (generated; don't edit)
    - `drivers/awsemulator/extract/`: the catalog extractor `just catalog` runs
    - `cdk/`: cloud-assembly handling (`strip.go`, `check.go` + tests)
    - `wiring/`: the engine with every driver and invoker; `typegen/`: the TypeScript types;
      `serve/`: the engine on stdio, which the app runs as `slipwork-engine`
    - `cmd/slipwork-engine/` (the engine alone, for development; the package links
      `slipwork-engine` to `slipwork`, which serves the engine under that name),
      `cmd/slipwork-typegen/` (`just types`), `cmd/slipwork-catalog/` (`just catalog`, through
      `scripts/catalog.sh`)
- `src/frontend/`: the desktop app's UI (the renderer): React + Vite + Tailwind + shadcn/ui on UI SDK
  (`@ui-sdk/react`, beta). It reaches the engine only through `window.slipwork`
  - `src/api/`: `types.ts` is generated by `just types` from the engine's Go types (a Go test fails
    while it is stale; never edit it), `bridge.ts` is the contract with the desktop app,
    `client.ts` and `queries.ts` are the typed calls and TanStack Query hooks
  - `src/features/<service>/`: one fixed view per service, plus `instances/` and `catalog/`
    (coverage, and a call to any operation); `src/components/schema-field.tsx`: forms built from
    schemas; `src/components/ui/`: shadcn components
  - Navigation: the top bar's instance dropdown (`components/instance-menu.tsx`) picks the
    instance; the left panel (`components/side-nav.tsx`, scrolling on its own below the sticky
    header) lists the catalog and each service with its own UI under its section, from
    `features/service-views.ts`; every page opens with `PageBreadcrumb`. To add a service's UI:
    build it under `features/<service>/`, add its routes in `router.tsx`, then add it to
    `service-views.ts` with one of `serviceSections`. Give a service's pages sibling paths
    (`/ses/identities`, `/ses/sent`): a page counts as current for every route under its path
  - `src/features/s3/settings/`: bucket settings. `specs.ts` describes each one as data (its
    operations, where its value sits, which of six kinds of view edits it); `views.tsx` holds the
    kinds: toggle, document, keyValue, ruleList, collection, form. Adding a setting is a spec plus
    its round trip in `src/engine/invoke/aws/settings_test.go`, which a test enforces
- `src/desktop/`: Electron main process and preload (esbuild). Runs `slipwork-engine` and relays
  the renderer's calls; `test/smoke.mjs` drives the built app with playwright-core
- `nix/`: packages for `slipwork` (one binary, with `slipwork-engine` a link to it), `slipwork-desktop` (Linux; nixpkgs'
  Electron around the UI and engine), `aws-emulator` (repackaged AWS `.deb`), `aws-cdk` (npm), and
  the dev shell
- `examples/python-cdk/`: sample stack covering every common custom-resource kind; the e2e target
- `test/e2e/run.sh`: deploy, verify and destroy the sample against a fresh emulator
- `.github/workflows/`: CI (`build.yml`: one x86_64-linux job running `just check`, `nix build`, e2e, and
  the desktop smoke test) and update bots
- `.config/`: golangci-lint, ruff, typos and Biome configs (not at repo root; `just` passes them)
- `.mcp.json`: shadcn MCP server, run from the pinned CLI in `src/frontend/node_modules`
- `.claude/skills/ui-sdk`: symlink to the UI SDK skill in `node_modules`; `just web-deps` creates it (gitignored)

## Environment

- Every tool (go, golangci-lint, cdk, aws-emulator, uv, ruff, just, …) comes from the Nix dev
  shell, which direnv loads. If a tool is missing, run the command through `nix develop -c <cmd>`;
  don't install anything globally.
- **Never add, install or run a package without asking first.** That covers new dependencies
  (npm, Go modules, Python, Nix) and one-off runners that fetch from a registry (`npx <pkg>`,
  `npm exec`, `uvx`, `go run <pkg>@<version>`, `nix run nixpkgs#…`). Run tools by their dev-shell
  name: `biome`, not `npx biome`. An `npx` for a tool that isn't installed locally downloads
  whatever package has that name, which once ran an unrelated `biome@0.3.3`.
- In the dev shell, `slipwork` is a wrapper that rebuilds from the working tree into `.slipwork/bin/` on
  each call, so it always reflects your current code.
- Developed and tested on x86_64-linux; the flake also builds for aarch64-linux and aarch64-darwin, but CI doesn't
  (no native `aws-emulator` on macOS). It also compiles for Windows, untested; there the engine
  can only kill an instance it manages, not stop it gracefully, and the process tests are Unix-only.
  Emulator telemetry is off (`EMULATOR_TELEMETRY=off`); keep it that way.

## Commands

Use `just` recipes rather than calling tools directly; they hold the right flags and config paths.

```sh
just verify             # fast: fmt-check, lint, unit tests (the Stop hook runs this)
just check              # what CI runs: verify, plus nix flake check
just fmt                # format everything (Go, Nix, Python, shell, TOML, justfile)
just test-go -run Strip -v   # Go tests with extra flags
just e2e                # end to end, MODE=strip (needs free port 9297; takes minutes)
just e2e emulator       # keep custom resources; EXPECTED TO FAIL until the emulator catches up
just build              # nix build .#slipwork .#slipwork-desktop .#aws-cdk .#aws-emulator
just desktop            # build the engine, UI and Electron app, then run it (real ~/.aws/emulator)
just ui-add tabs        # add shadcn components with the pinned CLI
just types              # regenerate src/frontend/src/api/types.ts from the engine's Go types
just catalog            # extract the pinned emulator release's catalog (needs network)
just dev-desktop        # the desktop app on Vite's dev server, with hot reload for the UI
just smoke-desktop      # drive the built app end to end under Xvfb (ports 9481 and 9482)
just smoke-desktop-package   # the same against the Nix package, as CI runs it
```

## Verification

Automatic, through the project hooks in `.claude/settings.json` (scripts in `scripts/hooks/`):

- **After every file edit:** the file is formatted, then linted where a single-file linter
  exists (shell, Python, Nix, TypeScript). A lint failure comes back to you; fix it before
  moving on. Go is linted by `just verify`, since golangci-lint works on whole packages.
- **Before ending a turn:** `just verify` runs if the working tree changed since its last pass.
  A failure blocks the stop once; fix it. If it still fails, say so; don't hide it.

By hand, depending on the change:

| Change                                                              | Run |
| ------------------------------------------------------------------- | --- |
| Anything, before calling work done or committing                    | `just check` |
| Strip behavior, the deploy path, emulator process handling          | `just e2e` |
| Go or frontend dependencies, anything in `nix/`                     | `just build` (catches a stale `vendorHash` or `npmDepsHash`) |
| The UI or the desktop app                                           | The desktop smoke test (`src/desktop/test/smoke.mjs`; see its header) on a spare port, never 9297, and look at its screenshots |
| IPC rules, instance ownership, file handling                        | Their specific tests (`src/engine/rpc/conn_test.go`, `src/engine/instance/registry_test.go`, `src/engine/cmd/slipwork-engine/main_test.go`, `src/engine/drivers/awsemulator/*_test.go`) and the desktop smoke test, and name them in your summary |
| A new domain term or rule                                           | Ask first; then update `docs/ontology.md` |

Every new behavior gets a test that fails without it; every bug fix starts with a failing test.
When reporting, list which checks ran and their results. Never claim a check you didn't run.

## Gotchas

- **Go dependency changes** break `nix build .#slipwork` until `vendorHash` in `nix/slipwork.nix` is
  updated: set it to `lib.fakeHash`, build, and copy the hash from the error.
- **Frontend dependency changes** (`package-lock.json`) break `nix build .#slipwork` the same way:
  update `npmDepsHash` for the `web` derivation in `nix/slipwork.nix`; for `src/desktop`, update
  `npmDepsHash` in `nix/slipwork-desktop.nix`.
- **Electron is pinned twice, and both must match**: `src/desktop/package.json` pins the version
  nixpkgs ships (its types and the smoke test target it), and `nix/slipwork-desktop.nix` refuses to
  build when they differ. When `flake.lock` moves nixpkgs' `electron`, bump the npm pin with it.
- **UI SDK is beta** and pinned exactly (`0.1.0-beta.24`, with `shadcn` 4.24.0). Bump them together,
  re-run `just ui-add` for changed components, and read `node_modules/@ui-sdk/react/docs/` (the docs
  for the installed version) rather than the website.
- **The app drives a real emulator.** Only Electron's main process talks to `slipwork-engine`, over
  stdio, with no network port. The renderer reaches it only through the preload's `window.slipwork`:
  methods `engine.hello` marks `mainOnly` (those taking file paths) are refused, file paths come only
  from files the person chose, the UI loads only from `app://` under a strict CSP, and navigation, new
  windows and permission requests are blocked, except writing text to the clipboard
  (`clipboard-sanitized-write`, for copy buttons; reading it stays refused, and the smoke test
  checks both). Keep these rules (`src/desktop/src/`).
- **The engine owns only the instances it started (managed).** It runs each as a child (own process
  group, `Pdeathsig` on Linux) and stops them when its stdin closes or on SIGINT/SIGTERM. It never
  stops an external instance and won't start one on a busy port; `slipwork start` follows the same
  rules for its own process. Keep these rules and their tests (`instance/registry_test.go`,
  `drivers/awsemulator/*_test.go`, `cmd/slipwork-engine/main_test.go`). Always pass `--telemetry off`.
- **Agent bridge** (`src/agent.ts`): agents see only UI SDK components, so make navigation a
  `Button`, not an `<a>`. Mark anything destructive `data-agent-confirm` (use `ConfirmButton`);
  with no `allow` callback the bridge then leaves it to a person.
- **Dialogs render in place**, not in a portal, so they inherit CSS from where they're opened: a
  dialog in a table cell got its `whitespace-nowrap` and overflowed. `DialogContent` and
  `AlertDialogContent` in `components/ui/` add `whitespace-normal` for this; re-running
  `just ui-add dialog` or `alert-dialog` drops it, so put it back.
- **Bumping AWS Emulator**: use `just update-emulator [version]` only. It verifies AWS's GPG
  signature before writing the hash. Never hand-edit the version or hash in `nix/aws-emulator.nix`.
  Then run `just catalog` in a fresh dev shell (so `aws-emulator` is the new release: the script
  checks the release's tag is the binary's commit) and commit the new `catalogs/<version>/`; a test
  fails while the pinned release has no catalog. The update bot does both.
- **Catalog levels come from the release's source** (`drivers/awsemulator/extract`): a scaffolded
  stub or an unwired operation is none; an implemented one is partial while a known issue for it is
  open in `issues/things-that-do-not-work/`, otherwise works. Verified needs published fidelity
  results, which don't exist yet. Never set a level by hand; change the extractor and re-extract.
  Resource types (rule 14) come from the release's CloudFormation source: recognised types from
  `AWS_RESOURCE_TYPES` in `resource_types.rs`; created types from every type `provisioner_for`
  (in `provisioner.rs` or `provisioner/provisioner_for.rs`; extraction fails without it)
  dispatches, or the provisioner and provisioning modules name in code (a heuristic: a type merely
  mentioned there counts as created); and open issues by title. Each may name a type as a string
  or as a constant, resolved through the `const NAME: &str = "AWS::…"` definitions (wrapped or
  not) under CloudFormation's `src/state`; names in line comments don't count.
- **Unions**: the AWS SDK writes each union as an interface, so `invoke/aws/unions.go` lists their
  variants. `TestUnionsCoverEveryOperation` fails when an SDK update, or a new service, adds one.
  Smithy document types (any JSON) are interfaces too, one per service package: `documents` in the
  same file lists each with its `NewLazyDocument`, and the same test fails on a new one.
- **Clients that need care** (`invoke/aws/invoker.go`): S3 uses path-style addresses, since bucket
  subdomains of an IP can't resolve. CloudFront KeyValueStore keeps the instance's host (the SDK
  puts the store's account in front of it) and signs with SigV4: the emulator answers SigV4A,
  which the SDK would use, with AccessDenied.
- **Bumping the CDK CLI**: follow the comment at the top of `nix/aws-cdk.nix`. Bump it whenever
  `aws-cdk-lib` in `examples/python-cdk/uv.lock` moves: a CLI older than the library's
  cloud-assembly schema refuses to read `cdk.out`. nixpkgs' `aws-cdk-cli` lags, so we don't use it.
- **e2e is Docker-free on purpose**: it sets `DOCKER_HOST` to a dead socket, and refuses to run if
  the port is taken so it never touches someone else's emulator state. Don't weaken either guard.
- **`StripAssembly` deletes its destination**. It only does so when the destination is empty or holds
  the `.slipwork-stripped` marker, and never the source or a path inside or around it. Keep these checks
  intact and tested when changing it.
- Strip must stay conservative: dropped Outputs are a warning, but these are hard errors (`ErrBlocked`,
  resolved with `--keep`): a resource still referencing a stripped one (`Ref`, `Fn::GetAtt`, `Fn::Sub`),
  directly or through a dropped nested-stack Output; and a dropped Output that is exported. A `--keep`
  ID matching no custom resource is an error too (`ErrUnknownKeep`). Any error removes the destination.
  `asset.*` directories are never scanned for templates.

## Conventions

- Go: gofumpt + goimports with local prefix `github.com/AndrewFarber/slipwork`. Wrap errors with
  context (`fmt.Errorf("...: %w", err)`). Send user output via `cmd.OutOrStdout()` /
  `cmd.ErrOrStderr()` so commands stay testable.
- Shell: `set -euo pipefail`, 2-space indent (shfmt), clean under shellcheck. In the justfile, pass
  recipe arguments as `"$1"` / `"$@"`, never interpolate them (`positional-arguments` is set).
- TypeScript: Biome (`.config/biome.json`, run from `src/frontend` and `src/desktop`), double quotes, no semicolons,
  line length 100; the type-check (`tsc`) must pass. Don't reformat `components/ui/` by hand beyond Biome.
- Python (example app only): ruff, py312, line length 100; dependencies via `uv` with the locked
  `uv.lock`.
- Generated or local-only paths (`.slipwork/`, `cdk.out/`, `.venv/`, `result`, `node_modules/`,
  `src/desktop/dist/`, `src/desktop/renderer/`, a `cli` binary from `go build ./src/cli`) are
  gitignored; don't commit them.
