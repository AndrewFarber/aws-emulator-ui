# AWS Emulator UI

AWS Emulator UI runs the AWS Emulator locally, shows what each service holds, calls any operation, and
deploys CDK apps onto it. It is an Electron desktop app; its engine (`src/engine`, TypeScript)
runs in the app's main process and calls the emulator through the AWS SDK for JavaScript's core,
with one client built from each service's Smithy model. It catalogs every service the release
ships (459 in 1.0.1325). Custom consoles exist for S3, SQS, SNS, Secrets Manager, SSM (Parameter
Store in the app), KMS, EventBridge, CloudWatch Logs, X-Ray, CloudWatch (alarms and metrics),
Route 53, IAM, STS, Cognito User Pools, SES (v2), ECR, ECS, EKS, CloudTrail, Lambda, API Gateway
(REST APIs, and v2: HTTP APIs), ACM, WAF v2, CloudFront, CloudFront KeyValueStore, RDS, DynamoDB,
Step Functions, EventBridge Scheduler, Kinesis Data Streams, Elastic Load Balancing v2 (ELB in the
app), EC2 (VPC networking in the app) and CloudFormation.

Adding a service: the extractor catalogs every service folder the release ships, and the
engine calls each from its model; a test fails if a model offers no protocol the engine speaks.
The one line a new service needs is its category (where AWS's console lists it) in
`src/engine/src/catalog/categories.ts`, sorted by service ID; a test fails without it. Adding a custom console for one: its `@aws-sdk/client-*` package as
an engine dev dependency, for types only (asked
for first), its namespace in
`src/engine/src/sdk.ts`, and its pages under `src/frontend/src/features/<service>/` (routes in
`router.tsx`, an entry in `service-views.ts` with its label, icon and pages, a step in the desktop
smoke test, which enables it first). The engine's methods and the catalog pages need no change.

Deploying: the Deploy page (CloudFormation) checks an assembly (`cdk.out`) against the release's
resource types, strips its custom resources into a new folder if the person asks (the emulator
can't run them yet), and deploys through the CDK's own toolkit. The emulator's CloudFormation has
been seen both failing on a custom resource and skipping them silently while reporting success, so
a deployment's result always lists what the release doesn't create and every custom resource.

## Ontology (binding)

`docs/ontology.md` defines the terms and rules for all new code, protocol fields, UI copy and
docs. AWS Emulator UI uses AWS's own words (Smithy's service, operation, shape, input, output, model
resource; CloudFormation's stack, stack resource, resource type; the CDK's assembly, asset,
bootstrap), and adds its own: release, catalog, coverage (implemented or not; created or not),
instance (managed or external), call, deployment, console, engine, app. Read it before engine or
app work. Use its words, not synonyms (no "backend", "schema", "view", "capability", bare
"resource"). If a change needs a concept or rule it doesn't have, stop and ask to change the
ontology first.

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

- `src/engine/`: the engine, an npm package. It depends on the AWS SDK for JavaScript's core
  (`@smithy/core`, `@aws-sdk/core`, `@smithy/node-http-handler`, `@smithy/signature-v4`) and
  `@aws-cdk/toolkit-lib`, never on Electron, so it runs
  and tests under plain Node. The `@aws-sdk/client-*` packages are dev dependencies: only their
  types are used, by the UI (`src/sdk.ts`), and a test keeps it so.
  - `src/protocol.ts`: every method, its params, result and flags (`mainOnly`),
    and the notifications; written once, here. `src/engine.ts` serves them; `src/errors.ts` gives
    every error a kind
  - `src/instances/`: the registry, the run folder (`~/.aws/emulator/<port>`), the emulator's
    process, its logs, and the watchdog (`watchdog.ts`) each managed process runs under. A
    managed instance runs as a process or in a container (ontology rule 17): `container.ts`
    runs `docker run --interactive` and holds its stdin, so the container stops when the app
    ends; `docker-binary.ts` finds the CLI on PATH, then at each platform's known install paths
    (an app opened from the macOS Finder gets no shell PATH), and runs it with its own folder
    first on PATH (Docker Desktop's credential helper sits beside it); `docker.ts` talks to
    Docker through its CLI (no SDK): the daemon's mode (rootful
    Linux runs the container as the person; a daemon running Windows containers can't run
    one), the image, a container's arguments (every port
    on 127.0.0.1, the same inside and out: its own and a range of ten for resource endpoints,
    `EMULATOR_LISTENER_PORT_RANGE`, picked one start at a time, `ListenerRanges`), and
    removing containers an ended app left behind. The
    run folder's `ca.pem` is always read from the folder: a container's config names the
    path inside it
  - `container/`: the image a container instance runs, which the engine builds on first use
    (it downloads the release's package): Debian's official image by digest and AWS's `.deb`,
    checked by SHA-256 from `release.json`, with an entrypoint that stops the emulator when
    stdin closes. `build.mjs` copies it into `dist/container`, with `release.json` beside
    its files (the tests' `imageDir` is put together the same way)
  - `src/calls/`: the generic call (`caller.ts`); a service's Smithy model turned into the SDK's
    schemas, protocol, signing name and errors (`sdk-service.ts`); one client per service and
    instance built from them (`clients.ts`); JSON to SDK values from the release's shapes
    (`shapes.ts`); S3 bodies a JSON call can't carry: uploads, downloads, an object's start
    for its preview, typed text (`transfers.ts`); presigned URLs (`presign.ts`); active services
    (`active.ts`: every page of CloudTrail's LookupEvents, write calls that didn't fail, each
    event source mapped to services by their models' `cloudTrailEventSource` (else the SigV4
    signing name's host), which the store
    reads from every model once per release, `sourcesOf`). The SDK's
    schema format is its own internal one: `test/protocols.test.ts` round-trips every protocol
    against the real emulator, so an SDK bump that changes it fails there
  - `src/catalog/`: catalogs and coverage (`store.ts`: shipped catalogs, then downloaded ones), and
    a service's Smithy JSON read into its operations and shapes (`smithy.ts`). Downloaded catalogs
    (ontology rule 13): `download.ts` fetches a release's from this repo's GitHub release
    `catalog-<release>` (`catalogTag` in `catalog.ts`; published once and never changed, so a
    catalog's fields may only grow, optional) into the app's data folder (`appData`, Electron's
    `userData`: `catalogs/<release>`, written in `catalog-downloads/` and moved into place last),
    keeping it only when `attestation.ts` verifies the manifest's attestation with Sigstore (`@sigstore/verify`,
    the trusted root from `@sigstore/tuf`, cached in `sigstore/`): signed for
    `publish-catalog.yml` on `refs/heads/main` exactly (`catalogPublisher`), and every file's
    SHA-256 matching the manifest. `test/testdata/sigstore/` holds a real GitHub Actions
    attestation and a trusted root, so the tests run offline
  - `src/cdk/`: strip and check an assembly; deploy one (`deploy.ts`, through `deploy-worker.ts`)
  - `src/inbox/`: the inbox and capture (ontology rule 15). Capture follows each user pool's
    region: in every region with a pool, `capture.ts` sets up a KMS key, an SQS queue
    (`aws-emulator-ui-inbox`) and a Python forwarder (`zip.ts` zips it;
    `aws-emulator-ui-inbox-forwarder-<region>`, since the emulator keeps one function namespace
    for every region), with one IAM role for all of them, points the region's user pools'
    custom sender triggers at its forwarder (an `UpdateUserPool` that writes back every other
    member of the release's input shape), and reads its queue; `encryption-sdk.ts` decrypts
    each code (AWS Encryption SDK message version 2, suite 0x0478 only, as the emulator writes
    it); `inbox.ts` runs one loop per instance: always on a managed one, switched by the person
    on an external one. It looks for user pools in every region the app offers (the engine's
    `regions`) and the run folder's: every tick until a region is set up, then every fifth. It
    sets up only in the instance's enabled regions (Account's `ListRegions`, every offered
    region when the release lacks it, the last answer when a look fails); a pool in any other
    region is listed as not captured, and switching off still releases it. A
    pool is capture's when its senders name a forwarder, by its exact name; switching
    off finds what capture made in every region by name (not from memory), so it works after a
    failed setup or a restart. It sets nothing up in a region until that region has a user pool
    (so a fresh instance shows no active services), resumes on an external instance an earlier
    run left it on, backs off in each region on its own while that region fails (capture stays
    on while any set-up region works), and sets a
    region up again only when part of its setup there is missing.
    `test/inbox.test.ts` decrypts a real captured code (`testdata/inbox/`) and runs capture end
    to end against the real emulator
  - `extract/`: the catalog extractor `scripts/catalog.sh` runs, for `publish-catalog.yml`, or
    by hand into `.aws-emulator-ui/extracted` to try a change. It finds the services itself:
    every `services/service-com-amazonaws-*` folder with a `smithy-model/`, its ID from its
    model's sdkId. Any folder that fails (no model, a model that doesn't load, a handler for an
    operation the model lacks, a service ID two folders share) fails the run, naming each one
  - `release.json`: the one file naming the AWS Emulator release AWS Emulator UI supports,
    and its two `.deb`s' SHA-256s (amd64, arm64). Everything that needs the release reads it
    here: the container image, the dev shell's `aws-emulator` (`nix/aws-emulator.nix`), the
    shipped catalog (`nix/catalog.nix`, `scripts/fetch-catalog.mjs`) and the app's release
    tag (`scripts/app-release.sh`). `just dev-bump-emulator` (`scripts/just/dev-bump-emulator.sh`)
    moves it: to the newest release with a published catalog (or the one given, which must
    have one), each `.deb` kept only when its signature verifies against AWS's key
    (`keys/aws-emulator.asc`), then ships that release's catalog, so both files move in one
    pull request
  - `shipped-catalog.json`: the SHA-256 of each file of `release.json`'s release's catalog,
    and nothing else (the release is written only in `release.json`), written by
    `scripts/ship-catalog.sh` (`just dev-bump-emulator` runs it; don't edit).
    `nix/catalog.nix` (`.#catalog`) fetches each file from the release's GitHub release by its
    hash, and `just dev-catalog-install` links the result at `catalogs/` (gitignored), which
    the tests, the builds and the custom-console skill read: `catalogs/<release>/` holds
    `catalog.json` plus each service's Smithy JSON with the release's local additions,
    gzip-compressed as `<service>.json.gz`; the store reads each one lazily. A test checks the
    folder is the release's and holds these files, file for file
  - `test/`: `node:test` tests; `fixtures/` has a fake emulator, a fake docker CLI and helpers,
    `testdata/` fixtures. Tests needing the real `aws-emulator` skip without it and run it in a
    temporary HOME. The real-Docker test in `containers.test.ts` runs only with
    `AWS_EMULATOR_UI_TEST_DOCKER=1`: it builds the image the first time. `cdk-deployment/` is
    the CDK deployment test (`just test-cdk-deployment`, not a `node:test` file): `run.sh`
    synthesizes its sample app, `python-cdk/` (a stack covering every common custom-resource
    kind; its guards: Docker unreachable, the port free), then `cdk-deployment.ts` checks,
    strips, deploys, verifies and deletes it through the engine
- `src/frontend/`: the app's UI (the renderer): React + Vite + Tailwind + shadcn/ui on UI SDK
  (`@ui-sdk/react`, beta). It reaches the engine only through `window.awsEmulatorUi`
  - `src/api/`: `types.ts` re-exports the engine's protocol, `bridge.ts` is the contract with the
    desktop app, `client.ts` and `queries.ts` are the shared core (engine calls, `sdkCall`,
    instance and catalog hooks, shared query keys and helpers), `<service>/client.ts` and
    `<service>/queries.ts` (folders named as in `src/features/`) each service's typed calls and
    TanStack Query hooks, `assemblies.ts` the Deploy page's
  - `src/features/<service>/`: one custom console per service, its folder named for the service
    or its label, with these exceptions: `apigateway/` is API Gateway v2's (`apigatewayv2`),
    `apigateway-rest/` is API Gateway's (`apigateway`), and `cloudfront-functions/` holds two
    consoles' pages (CloudFront's Functions and CloudFront KeyValueStore's console). Plus
    `instances/`, `catalog/`
    (coverage, and a call to any operation), `services/` (Choose services, and the enabled
    services: a per-person list of service IDs in the renderer's `localStorage`,
    `aws-emulator-ui.enabledServices`), `active/` (Active services, ontology rule 14) and `console/`: the generic console any service has
    (`/catalog/<service>/console`), built only from its model (`groups.ts` finds what it lists,
    reads, creates and deletes: model resources, then operations grouped by noun); `src/components/shape-field.tsx`: forms built from shapes;
    `src/components/ui/`: shadcn components
  - Navigation: the top bar's instance dropdown (`components/instance-menu.tsx`) picks the
    instance, and the Catalog, Active services and Settings buttons beside it
    (`components/top-nav.tsx`) open `/catalog`, `/active` and `/services` (Choose services);
    Inbox, on the bar's right beside the theme toggle, opens `/inbox` (`features/inbox/`,
    `api/inbox.ts`); the left panel
    (`components/side-nav.tsx`, scrolling on its own below the sticky header) lists only the
    enabled services, under their categories in the protocol's (none enabled: no panel)
    order (`categories`, from the engine). Each has Operations, then its custom console's pages
    from `features/service-views.ts`, which also gives its label and icon; a service without a
    custom console has Console (generic) first, and one with a custom console reaches its generic
    console from Operations (Open the generic console), so Operations is current there. Enabling
    changes only what the person sees (ontology rule 12): the catalog lists every service either
    way. Every page opens with `PageBreadcrumb`. Give a service's pages
    sibling paths (`/ses/identities`, `/ses/sent`): a page counts as current for every route
    under its path
  - `src/features/s3/settings/`: bucket settings. `specs.ts` describes each one as data (its
    operations, where its value sits, which of six kinds of view edits it); `views.tsx` holds the
    kinds: toggle, document, keyValue, ruleList, collection, form. Adding a setting is a spec plus
    its round trip in `src/engine/test/calls.test.ts`, which a test enforces
- `src/desktop/`: Electron main process and preload (esbuild). `build.mjs` bundles the engine into
  `dist/main.cjs`, its watchdog and deploy worker beside it, the shipped catalog into `dist/catalogs`,
  and the CDK toolkit with its dependencies into `dist/node_modules`. `src/guards.ts` holds the
  main process's security checks as plain functions (`test/guards.test.ts` runs them under plain
  Node); `test/smoke.mjs` drives the built app with playwright-core, and `test/smoke-launch.mjs`
  only opens one and checks it starts (and says what to install when nothing can start an
  instance), for the packages (`scripts/test-launch.sh`) and `just test-nix-run`. `forge.config.mjs` is
  Electron Forge's, for the packages without Nix: it packages `package.json`, `dist/` and
  `renderer/` around Electron's official binary (no asar). For the `.deb`, with `deb/postinst`
  and `deb/postrm`, which set `chrome-sandbox` setuid and add (or remove) an AppArmor profile
  allowing user namespaces; for Windows, Squirrel's installer (`@electron-forge/maker-squirrel`;
  `src/squirrel-startup.ts`, imported first by `main.ts`, with `src/squirrel.ts`, answers its install events by adding or
  removing the Start menu shortcut and quitting); for macOS, only the app, named "AWS Emulator
  UI" there, which `scripts/package-desktop.sh` signs ad hoc and puts in a `.dmg` itself
  (`scripts/make-dmg.sh`, macOS's `hdiutil`: `maker-dmg` needs native modules). Every package
  (`.deb`, `.dmg`, installer) is built without Nix by `scripts/package-desktop.sh <linux|darwin|win32>`,
  each architecture on a runner of its own (Node's `process.arch`): it fetches the
  shipped catalog (`scripts/fetch-catalog.mjs`) and Electron's zip (`scripts/fetch-electron.mjs`,
  by the SHA-256s in `electron-zips.json`), each checked by its SHA-256
  (`scripts/fetch-verified.mjs`), and copies `electron-winstaller`'s 7-Zip into place, which its
  install script (skipped) would do. `assets/app-icon.ico` is Windows' icon (made like the others,
  `-define icon:auto-resize=256,128,64,48,32,24,16`); the `.icns` is made on macOS from
  `app-icon.png` with `sips` and `iconutil`.
  `assets/app-icon.png` is the icon's original; every other icon is made from it and committed:
  `assets/desktop-icons/desktop-icon-<size>.png` (the app menu's, both packages, installed as
  `hicolor/<size>x<size>/apps/aws-emulator-ui.png`), `assets/window-icon.png` (256; `build.mjs`
  copies it into `dist/` for the window) and `src/frontend/src/assets/header-icon.png` (64; the
  top bar's in the light theme). `header-icon-dark.png` is the dark theme's: transparent outside
  the outlines, its lightness inverted and lifted (`-fuzz 12% -fill none -draw 'color 0,0
  floodfill' -colorspace HSL -channel B -negate -gamma 2.3 +channel -colorspace sRGB`, then
  resized). To remake them, with ImageMagick from the flake's nixpkgs (no dependency of the
  build): `nix shell --inputs-from . nixpkgs#imagemagick -c magick assets/app-icon.png -filter
  Lanczos -resize <size>x<size> -strip -define png:exclude-chunks=date,time <the icon>`
- `nix/`: `aws-emulator-ui` (Linux; nixpkgs' Electron around the UI and engine; it starts the
  person's own `aws-emulator` from PATH and ships none; what `nix run` builds), `aws-emulator.nix` (the dev shell's
  `aws-emulator`: the flake input `aws-emulator`'s package
  ([aws-emulator-nix](https://github.com/AndrewFarber/aws-emulator-nix): AWS's signed `.deb`
  repackaged, telemetry off by default, with an install check that starts it), overridden to
  the release `src/engine/release.json` names, so moving the input never moves the release), and the
  dev shell. Nix is for local development and the checks only: no package anyone downloads is
  built with it
- `.github/workflows/`, four of them for the app (each job running the `just` recipe of its
  name where it has one):
  - `check.yml`, on every pull request and push (x86_64-linux, in the dev shell, each job set
    up through `.github/actions/nix-setup`): `lint`, `test-unit`, `test-smoke` (the app built
    from source under Xvfb, after the engine's real-Docker test, which builds the container
    image, with `SMOKE_CONTAINER=1`), `test-cdk-deployment` and `test-nix-run` (`just test-nix-run`:
    the flake's package, what `nix run` builds, built and launched; the only job that builds
    through Nix rather than in the dev shell); on failure each uploads its screenshots or
    logs. Every job runs every time: the slowest sets how long a run takes. `build.yml` and
    `update-lock.yml` call it too, so a Nix build that fails holds up the nightly packages and
    a `flake.lock` move
  - `build.yml`, nightly at 03:00 (main only):
    `scripts/app-build-plan.sh` decides from the tags: main's version is built as it is when
    it has no tag `app-<version>-emulator-<release>`, nothing happens when its tag is at main's
    head, and otherwise the patch number is bumped (`scripts/bump-app-version.sh`). It runs
    `check.yml` (every job), pushes the bump to main, then calls `build-packages.yml` with that
    commit. Only when all six launched, `record` checks they are all there
    (`scripts/app-packages.sh`, which `publish-app.yml` runs too), attests them, uploads
    `build-info` (version, release, tag, commit; kept 10 days, like the packages) and pushes
    the tag at the commit. It shares update-lock's concurrency group: both push to main
  - `build-packages.yml`, called by `build.yml`, or run by hand on a branch (it builds the
    branch's head and pushes, tags and publishes nothing; the only way to try a packaging
    change before it merges): `build-deb` (`ubuntu-latest`, `ubuntu-24.04-arm`; the `.deb`
    installed with `apt`), `build-macos` (`macos-15`, `macos-15-intel`) and `build-windows`
    (`windows-latest`, `windows-11-arm`), each building its runner's package without Nix
    (`package-desktop.sh`) and launching it (`test-launch.sh`). No `just` recipe builds
    these: each needs a machine of its own platform
  - `publish-app.yml`, weekly (Tuesday 05:00, main only),
    rebuilds nothing: `scripts/app-publish-pick.sh` finds the newest `build.yml` run of the
    last 7 days with `build-info`, and unless its tag is published it creates the GitHub
    release on that tag, marked Latest, with its six packages and `SHA256SUMS`, named without
    the version (`aws-emulator-ui_amd64.deb`, `aws-emulator-ui_macos_arm64.dmg`,
    `aws-emulator-ui_windows_x64.exe`), so `releases/latest/download/` serves the newest
    (`scripts/app-release.sh` names the tag: `src/desktop/package.json`'s version and the
    shipped catalog's release; `scripts/app-release-notes.sh` writes its notes).
    Both publish workflows delete a failed upload's draft first
    (`scripts/delete-draft-releases.sh`). `just test-ci` tests the scripts (a stand-in `gh`)

  `publish-catalog.yml` (daily at 02:00, main only)
  publishes a catalog, once, for the newest LTS release in AWS's `versions.json` when it has
  none yet, not every release: AWS's LTS stream holds nearly every build, and the app moves
  only to a release with one (`scripts/catalog-releases.sh`; a draft left by a failed
  upload doesn't count, and a published one is never redone, so an extractor change reaches
  only new releases): `scripts/publish-catalog.sh <release>` extracts it from AWS's source at
  the release's tag (`scripts/catalog.sh`, no binary needed) and writes `manifest.json`, then
  the job attests the manifest (`actions/attest-build-provenance`), deletes any draft of the
  tag, and creates the GitHub release with `--latest=false`. A service `categories.ts` doesn't
  name is listed under Other (ontology rule 11). The app checks the workflow's path and
  branch: don't rename it. Update bots: `update-lock.yml` moves `flake.lock` (nixpkgs,
  `aws-cdk-cli` and `aws-emulator`, whose packaging only) weekly: the new lock is committed on the branch `update-lock`, `check.yml` checks
  that commit (its `ref` input), and main is fast-forwarded to it;
  `.github/dependabot.yml` bumps the npm packages, the example's `uv.lock` and
  the actions weekly, after a 14-day cooldown (never Electron; UI SDK together with `shadcn`)
- `scripts/`: what CI and the recipes call. `scripts/just/` holds the longer recipes' bodies,
  one script per recipe, named after it (`just test-smoke` runs `scripts/just/test-smoke.sh`), so
  the justfile stays a list of one-line recipes; a short one stays inline
- `.config/`: ruff, typos, Biome and zizmor configs (not at repo root; `just` passes them).
  pyright's settings are in the CDK deployment test's `python-cdk/pyproject.toml`
- `.mcp.json`: shadcn MCP server, run from the pinned CLI in `src/frontend/node_modules`
- `.claude/skills/ui-sdk`: symlink to the UI SDK skill in `node_modules`; `just
  npm-install-frontend` creates it (gitignored)
- `.claude/skills/custom-console`: researches, plans and builds a custom console
  (`/custom-console <service>`), with a model digest and a throwaway-emulator probe in
  `scripts/`; each console's research, plan and decisions live in `docs/consoles/<service>.md`

## Environment

- Every tool (node, electron, cdk, aws-emulator, uv, ruff, just, …) comes from the Nix dev shell,
  which direnv loads. If a tool is missing, run the command through `nix develop -c <cmd>`; don't
  install anything globally.
- **Never add, install or run a package without asking first.** That covers new dependencies
  (npm, Python, Nix) and one-off runners that fetch from a registry (`npx <pkg>`, `npm exec`,
  `uvx`, `nix run nixpkgs#…`). Run tools by their dev-shell name: `biome`, not `npx biome`. An
  `npx` for a tool that isn't installed locally downloads whatever package has that name, which
  once ran an unrelated `biome@0.3.3`. Pin npm packages exactly, to versions at least two weeks
  old, and resolve the engine's lockfile with `npm install --before=<two weeks ago>` so nothing
  in it is newer. `just lint-npm-pins` refuses a range, and each package's `.npmrc` saves exact
  versions. npm installs run with `--ignore-scripts`, locally as in the Nix build.
- Developed and tested on x86_64-linux; the flake also builds for aarch64-linux, but CI doesn't.
  AWS ships no native `aws-emulator` for macOS or Windows, so there the app runs instances only
  in a container (Docker Desktop); its packages are built and launched in CI, but no container
  instance has run on either yet (their runners can't run Linux containers). On Windows the
  watchdog (processes only) could only kill an emulator, not stop it gracefully. Emulator telemetry is off
  (`EMULATOR_TELEMETRY=off`, and `--telemetry off` on every start); keep it that way.

## Commands

Use `just` recipes rather than calling tools directly; they hold the right flags and config paths.

```sh
just verify             # fast, while working: lint (formatting, linters, type-checks) and test-unit
just check              # what check.yml runs: lint, test-unit, test-smoke, test-cdk-deployment, test-nix-run
just lint               # formatting, linters (incl. workflows, pyright) and type-checks
just test-unit          # the engine's, the UI's, the desktop app's and CI's scripts' tests
just fmt                # format everything (TypeScript, Nix, Python, shell, TOML, justfile)
just test-engine        # the engine's tests; e.g. `just test-engine --test-name-pattern strip`
just test-frontend      # the UI's unit tests (plain functions, no React)
just test-desktop       # the main process's security checks, without Electron
just test-smoke         # the app built from source, driven under Xvfb (ports 9481 and 9482)
just test-cdk-deployment           # the example CDK app, MODE=strip (needs free port 9297; minutes)
just test-cdk-deployment emulator  # keep custom resources; EXPECTED TO FAIL until the emulator catches up
just test-nix-run       # the flake's package (what `nix run` builds), built and launched (check.yml)
just dev-bundle-app     # build the UI and the app with its engine, without running it
just run                # build the UI and the app with its engine, then run it (real ~/.aws/emulator)
just dev-add-ui tabs    # add shadcn components with the pinned CLI
just dev-bump-emulator  # move to the newest release with a published catalog (or `just dev-bump-emulator 1.0.1404`)
just dev-catalog-install  # link the shipped catalog's files (hidden: the tests and builds run it)
just run-vite           # the desktop app on Vite's dev server, with hot reload for the UI
```

## Verification

Automatic, through the project hook in `.claude/settings.json` (its script in `scripts/hooks/`):

- **After every file edit:** the file is formatted, then linted where a single-file linter
  exists (shell, Python, Nix, TypeScript, GitHub workflows). A lint failure comes back to you; fix it before
  moving on. TypeScript is type-checked by `just verify`, since `tsc` works on whole projects.

Run `just verify` yourself before calling a change done (it isn't a hook: a Stop hook running it
slowed every turn). If it fails, fix it; if it still fails, say so; don't hide it.

By hand, depending on the change:

| Change                                                              | Run |
| ------------------------------------------------------------------- | --- |
| Anything, before calling work done or committing                    | `just check` |
| Strip, check or deploy, the deploy worker, emulator process handling | `just test-cdk-deployment` |
| npm dependencies, anything in `nix/`                                | `just test-nix-run` |
| Packaging (`package-desktop.sh`, `forge.config.mjs`, `deb/`)         | `build-packages.yml` run by hand on your branch (`gh workflow run build-packages.yml --ref <branch>`) |
| The UI or the desktop app                                           | `just test-smoke` (`src/desktop/test/smoke.mjs`; see its header) on a spare port, never 9297, and look at its screenshots |
| IPC rules, instance ownership, file handling                        | Their specific tests (`src/desktop/test/guards.test.ts`, `src/engine/test/instances.test.ts`, `containers.test.ts`, `cdk.test.ts`, `protocol.test.ts`) and the desktop smoke test, and name them in your summary |
| A new domain term or rule                                           | Ask first; then update `docs/ontology.md` |

Every new behavior gets a test that fails without it; every bug fix starts with a failing test.
When reporting, list which checks ran and their results. Never claim a check you didn't run.

## Gotchas

- **npm dependencies in Nix** come from each `package-lock.json` alone (nixpkgs' `importNpmLock`
  in `nix/aws-emulator-ui.nix`): every package is fetched from its `resolved` URL and checked
  against its `integrity` hash, so a lockfile change needs no edit there. `just test-nix-run`
  fetches them all, and `check.yml` runs it, so a lockfile Nix can't fetch fails the pull
  request that changes it.
- **Nix sees only files Git knows about.** A new file the flake uses (anything under `src/`,
  `nix/`) fails `just test-nix-run`'s `nix flake check` as "does not exist" until it's added
  (`git add`, or `git add -N` to stage nothing).
- **Electron is pinned twice, and both must match**: `src/desktop/package.json` pins the version
  nixpkgs ships (its types and the smoke test target it), and `nix/aws-emulator-ui.nix` refuses to
  build when they differ. When `flake.lock` moves nixpkgs' `electron`, bump the npm pin with it,
  and the official zips' hex SHA-256s in `src/desktop/electron-zips.json` (Linux, macOS and
  Windows, from the release's `SHASUMS256.txt`): every package fetches the npm pin's version (a
  test refuses pins for another version).
- **UI SDK is beta** and pinned exactly (`0.1.0-beta.24`, with `shadcn` 4.24.1). Bump them together,
  re-run `just dev-add-ui` for changed components, and read `node_modules/@ui-sdk/react/docs/` (the docs
  for the installed version) rather than the website.
- **The app drives a real emulator.** Only Electron's main process holds the engine; there is no
  network port. The renderer reaches it only through the preload's `window.awsEmulatorUi`: methods the
  protocol marks `mainOnly` (those taking paths) are refused, file paths come only from files the
  person chose, folders only from the folder dialog (`aws-emulator-ui:choose-folder`; the assembly
  methods accept no other), the UI loads only from `app://` under a strict CSP, and navigation, new
  windows and permission requests are blocked, except writing text to the clipboard
  (`clipboard-sanitized-write`, for copy buttons; reading it stays refused, and the smoke test
  checks both). Keep these rules (`src/desktop/src/`, the checks in `guards.ts` and their tests).
- **The engine owns only the instances it started (managed).** Each runs under a watchdog in a
  process group of its own, which stops the emulator's group when the app's pipe to it closes,
  however the app ended (the emulator ignores its own stdin); quitting stops them too. It never
  stops an external instance and won't start one on a busy port. Keep these rules and their tests
  (`src/engine/test/instances.test.ts` kills a stand-in app, and its whole process group, with
  SIGKILL, and sees the emulator go; the smoke test kills Electron).
- **Custom consoles call with the SDK's own types**: `sdkCall<Request, Result>` in
  `src/frontend/src/api/client.ts`, with the types from `src/api/sdk.ts` (type-only, re-exported
  from `src/engine/src/sdk.ts`; add a service's namespace there) wrapped in `Jsonified`, which is
  how they cross (timestamps as ISO strings, blobs as base64). Every console's calls use it, so a
  wrong member name, or a member the model says may be missing, is a type error. Only the generic
  `services.call` (the catalog's and the generic console's, by operation name) is untyped.
  Each `src/api/<service>/client.ts` maps SDK results to the UI's own types; its `queries.ts`
  wraps them in TanStack hooks.
- **Calls use AWS's member names as the model has them**: Smithy's, which the JS SDK keeps, so
  CloudWatch Logs and ECR are camelCase (`logGroupName`). Calls convert timestamps and blobs, and
  refuse unknown members and streaming operations, from the release's own shapes.
- **Clients built from models** (`src/engine/src/calls/clients.ts`): they send to the instance's
  endpoint as is, skipping the SDK's endpoint rules and host prefixes, and always sign with SigV4
  under the model's `aws.auth#sigv4` name. That's what keeps the old quirks away: S3 addresses
  buckets by path (bucket subdomains of an IP can't resolve), and CloudFront KeyValueStore keeps
  the instance's host (its rules put the store's account in front) and signs with SigV4 (its
  rules choose SigV4A, which the emulator answers with AccessDenied); `calls.test.ts` checks
  both. A service offering several protocols gets the first in `sdk-service.ts`'s order (CloudWatch:
  JSON 1.0). The SDK keeps one error registry per namespace for the whole process; each service
  registers all its model's errors before its client is made, so its own win
  (`calls-unit.test.ts` has two releases' models of one service).
- **Deployments** (`src/engine/src/cdk/deploy.ts`) run the CDK toolkit in a deploy worker of
  their own (Electron as Node), deploying a private copy of the assembly, with an environment
  pointing at that one instance only (its checked endpoint, keys and CA; every `AWS_*` and `CDK_*`
  setting removed). They refuse an external instance, and stop to ask before updating stacks that
  exist (error code `UpdateNeedsConfirmation`). The toolkit reads files next to its code, so it
  isn't bundled.
- **AWS Emulator releases**: people install `aws-emulator` themselves, any release. AWS Emulator UI
  supports the release `src/engine/release.json` names, on the platforms AWS ships
  (x86_64-linux, aarch64-linux; elsewhere in a container), and ships that release's catalog only;
  an instance of another release uses it, assumed, and the Catalog page offers to download its
  own release's catalog, if `publish-catalog.yml` published one (ontology rules 4, 13). Only a
  pull request moves it: `just dev-bump-emulator` (needs `gh`) moves to the newest release
  `publish-catalog.yml` published a catalog for (it publishes the newest LTS release's
  nightly), writing the release and its packages' SHA-256s and shipping its catalog together;
  no bot does. A
  new release's services need categories before it ships (`just test-unit` names them). Reload
  the dev shell (`direnv reload`) for the new binary. Check the smoke test against the new
  release: 1.0.1296 changed which S3 operations are stubs, and where API Gateway serves APIs.
- **Coverage comes from the release's source** (`src/engine/extract`), per service folder: a
  handler is a top-level `src/ops/*.rs` whose header names its operation (`//! @op Name`; files
  in subfolders such as `types/` are helpers); an operation whose handler is a scaffolded stub
  (`SCAFFOLDED, NOT IMPLEMENTED`), or that has no handler (`SKIPPED_STUBS.md` lists those), is
  not implemented; every other one is implemented. A service's model is the snapshot named after
  its folder (`com-amazonaws-s3-amazons3.json`), merged with every other JSON file beside it
  (`local-additions*.json`, and a few overlays named for what they add). The checkout holds only
  those files and CloudFormation's state (`sourcePaths`). Never set coverage by hand; change the
  extractor and re-extract. Resource types come
  from the release's CloudFormation source: recognised types from `AWS_RESOURCE_TYPES` in
  `resource_types.rs`; created types from every type `provisioner_for` (in `provisioner.rs` or
  `provisioner/provisioner_for.rs`; extraction fails without it) dispatches, or the provisioner and
  provisioning modules name in code (a heuristic: a type merely mentioned there counts as created).
  Each may name a type as a string or as a constant, resolved through the
  `const NAME: &str = "AWS::…"` definitions (wrapped or not) under CloudFormation's `src/state`;
  names in line comments don't count.
- **The CDK CLI** comes from the flake input `aws-cdk-cli`
  ([aws-cdk-cli-nix](https://github.com/AndrewFarber/aws-cdk-cli-nix): AWS's npm bundle, updated
  daily there), which `update-lock.yml` moves weekly. It must be at least as new as
  `aws-cdk-lib` in `src/engine/test/cdk-deployment/python-cdk/uv.lock`: a CLI older than the library's cloud-assembly
  schema refuses to read `cdk.out`. When a uv.lock bump outruns it, `nix flake update
  aws-cdk-cli`. nixpkgs' `aws-cdk-cli` lags, so we don't use it.
- **The CDK deployment test is Docker-free on purpose**: it sets `DOCKER_HOST` to a dead socket, and refuses to run if
  the port is taken so it never touches someone else's emulator state. Don't weaken either guard.
- **`stripAssembly` deletes its destination** (`src/engine/src/cdk/strip.ts`). It only does so when
  the destination is empty or holds the `.aws-emulator-ui-stripped` marker, and never the source or a path
  inside or around it. Keep these checks intact and tested when changing it.
- Strip must stay conservative: dropped Outputs are a warning, but these are hard errors
  (`StripError`; such an assembly is deployed without stripping): a stack resource still referencing a
  stripped one (`Ref`, `Fn::GetAtt`, `Fn::Sub`), directly or through a dropped nested-stack
  Output; and a dropped Output that is exported. Any error removes the destination. `asset.*` directories are never scanned for templates, and numbers stay
  exactly as written.

## Conventions

- TypeScript: Biome (`.config/biome.json`, run from `src/engine`, `src/frontend` and
  `src/desktop`), double quotes, no semicolons, line length 100; the type-check (`tsc`) must pass.
  The engine imports with `.ts` extensions (Node runs it with type stripping), uses no syntax
  stripping can't erase, and throws `EngineError` with a kind. Don't reformat `components/ui/` by
  hand beyond Biome.
- Shell: `set -euo pipefail`, 2-space indent (shfmt), clean under shellcheck. In the justfile, pass
  recipe arguments as `"$1"` / `"$@"`, never interpolate them (`positional-arguments` is set).
- Python (example app only): ruff, py312, line length 100; dependencies via `uv` with the locked
  `uv.lock`.
- Generated or local-only paths (`.aws-emulator-ui/`, `cdk.out/`, `.venv/`, `result`, `node_modules/`,
  `src/desktop/dist/`, `src/desktop/renderer/`, `src/desktop/out/`) are gitignored; don't commit them.
