# Slipwork

Go CLI that runs AWS Emulator locally and prepares CDK apps to deploy into it with the official
CDK CLI (`cdk`), through the emulator's CloudFormation. Its main job today is
`slipwork cdk strip`: copy a synthesized `cdk.out` and remove custom resources, which the
emulator can't run yet. Its CloudFormation has been seen both failing the deploy on a custom
resource timeout and skipping them silently while reporting success, so don't trust a green deploy. `slipwork ui` serves a web UI (Go API + embedded React
app) to start, stop, view and drive the emulator; S3 is the first service.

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
  from a clone, not `go install …@latest`); `go.mod` `ignore`s `examples/` and `src/frontend/`
  - `src/cli/`: cobra commands only (`main` package; builds as `slipwork` with `-o`). Keep logic out of here.
  - `src/engine/`: the engine (Phase 1 is building it; see the design doc's Engine tab)
    - `cdk/`: cloud-assembly handling (`strip.go` + tests)
    - `drivers/awsemulator/`: connection to an AWS Emulator instance (from its run folder
      `~/.aws/emulator/<port>`), and `Process`, which runs one as a child process
      (`process_<os>.go` per platform)
  - `internal/api/`: HTTP server for `slipwork ui`: JSON API under `/api/` (one file per service), SPA.
    Removed in Phase 1 step 8.
  - `internal/web/`: embeds the built frontend from `dist/` (gitignored except `.gitkeep`)
- `src/frontend/`: React + Vite + Tailwind + shadcn/ui on UI SDK (`@ui-sdk/react`, beta)
  - `src/api/`: typed API client and TanStack Query hooks; types mirror the Go structs by hand
  - `src/features/<service>/`: one fixed view per service; `src/components/ui/`: shadcn components
- `nix/`: packages for `slipwork`, `aws-emulator` (repackaged AWS `.deb`), `aws-cdk` (npm), and the dev shell
- `examples/python-cdk/`: sample stack covering every common custom-resource kind; the e2e target
- `test/e2e/run.sh`: deploy, verify and destroy the sample against a fresh emulator
- `.github/workflows/`: CI (`build.yml`: one x86_64-linux job running `just check`, `nix build`, e2e) and update bots
- `.config/`: golangci-lint, ruff, typos and Biome configs (not at repo root; `just` passes them)
- `.mcp.json`: shadcn MCP server, run from the pinned CLI in `src/frontend/node_modules`
- `.claude/skills/ui-sdk`: symlink to the UI SDK skill in `node_modules`; `just web-deps` creates it (gitignored)

## Environment

- Every tool (go, golangci-lint, cdk, aws-emulator, uv, ruff, just, …) comes from the Nix dev
  shell, which direnv loads. If a tool is missing, run the command through `nix develop -c <cmd>`;
  don't install anything globally.
- In the dev shell, `slipwork` is a wrapper that rebuilds from the working tree into `.slipwork/bin/` on
  each call, so it always reflects your current code.
- Developed and tested on x86_64-linux; the flake also builds for aarch64-linux and aarch64-darwin, but CI doesn't
  (no native `aws-emulator` on macOS). It also compiles for Windows, untested; there `slipwork ui`
  can only kill an emulator, not stop it gracefully, and the emulator tests are Unix-only.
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
just build              # nix build .#slipwork .#aws-cdk .#aws-emulator
just build-web          # build the UI into internal/web/dist (slipwork embeds it)
just dev-web            # API (slipwork ui --dev, :9296) + Vite with hot reload (:5173)
just dev-web --start-emulator   # same, and start an emulator tied to it
just ui-add tabs        # add shadcn components with the pinned CLI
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
| The UI                                                              | Check it in a browser against a throwaway emulator on a spare port (`aws-emulator -p <port>`, then `slipwork ui --emulator-port <port>`), never 9297 |
| Security guards, instance ownership, file handling                  | Their specific tests (`internal/api/server_test.go`, `src/engine/drivers/awsemulator/process_test.go`), and name them in your summary |
| A new domain term or rule                                           | Ask first; then update `docs/ontology.md` |

Every new behavior gets a test that fails without it; every bug fix starts with a failing test.
When reporting, list which checks ran and their results. Never claim a check you didn't run.

## Gotchas

- **Go dependency changes** break `nix build .#slipwork` until `vendorHash` in `nix/slipwork.nix` is
  updated: set it to `lib.fakeHash`, build, and copy the hash from the error.
- **Frontend dependency changes** (`package-lock.json`) break `nix build .#slipwork` the same way:
  update `npmDepsHash` for the `web` derivation in `nix/slipwork.nix`.
- **UI SDK is beta** and pinned exactly (`0.1.0-beta.24`, with `shadcn` 4.24.0). Bump them together,
  re-run `just ui-add` for changed components, and read `node_modules/@ui-sdk/react/docs/` (the docs
  for the installed version) rather than the website.
- **The UI drives a real emulator**: `slipwork ui` binds 127.0.0.1 only, refuses other `Host` headers
  (DNS rebinding) and cross-origin writes (CSRF), and serves downloads as sandboxed attachments.
  Keep these guards and their tests (`internal/api/server_test.go`).
- **`slipwork ui` owns only the emulator it started.** It runs it as a child (own process group,
  `Pdeathsig` on Linux, so it dies even if slipwork is SIGKILLed) and stops it on exit. It never stops
  an emulator it didn't start, and won't start one on a busy port. Keep both rules and their tests
  (`src/engine/drivers/awsemulator/process_test.go`). Always pass `--telemetry off`.
- **Agent bridge** (`src/agent.ts`): agents see only UI SDK components, so make navigation a
  `Button`, not an `<a>`. Mark anything destructive `data-agent-confirm` (use `ConfirmButton`);
  with no `allow` callback the bridge then leaves it to a person.
- **Bumping AWS Emulator**: use `just update-emulator [version]` only. It verifies AWS's GPG
  signature before writing the hash. Never hand-edit the version or hash in `nix/aws-emulator.nix`.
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
- TypeScript: Biome (`.config/biome.json`, run from `src/frontend`), double quotes, no semicolons,
  line length 100; `tsc -b` must pass. Don't reformat `components/ui/` by hand beyond Biome.
- Python (example app only): ruff, py312, line length 100; dependencies via `uv` with the locked
  `uv.lock`.
- Generated or local-only paths (`.slipwork/`, `cdk.out/`, `.venv/`, `result`, `node_modules/`,
  `internal/web/dist/`) are gitignored; don't commit them.
