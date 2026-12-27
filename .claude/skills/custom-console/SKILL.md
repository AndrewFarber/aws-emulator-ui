---
name: custom-console
description: Research, plan and build a custom console for one AWS service in AWS Emulator UI, or iterate on an existing one, keeping the reasoning in docs/consoles/<service>.md. Use when asked to add, design, redesign or extend a service's custom console ("a console for DynamoDB", "/custom-console dynamodb", "/custom-console acm plan", "rethink the SQS pages").
argument-hint: <service-id> [research|plan|build]
---

# Custom console

Builds one service's custom console in three phases, stopping for the person's sign-off after
Research and after Plan. Everything learned goes into `docs/consoles/<service>.md`, which is
committed, so a later session (or a later iteration) starts from it instead of starting over.

Arguments: the catalog's service ID (`acm`, `wafv2`, `cognitoidentityprovider`), and
optionally the phase to start at. With no phase, resume where the notes' `Status:` says.

Words: follow `docs/ontology.md` in the notes, the UI copy and the code. A service's pages are
its **console**; one route is a **page**; options for arranging pages are **layouts**. Qualify
"resource" (model resource, stack resource). If the console needs a concept the ontology
lacks, stop and ask before using it.

## 0. Orient

1. Read `docs/ontology.md`, and CLAUDE.md's Layout and Gotchas on custom consoles.
2. Find the service ID: `src/engine/catalogs/<release>/catalog.json` (`just dev-catalog-install` links it) lists every service. If
   the person gave a name ("Cognito"), confirm the ID with them.
3. Read `docs/consoles/<service>.md` if it exists, and resume at its status. If not, create it
   from `notes-template.md` (beside this file) with `Status: research`.
4. Check `src/frontend/src/features/service-views.ts`. If the service already has a custom
   console, this is an iteration: read its pages under `src/frontend/src/features/<folder>/`
   and `src/frontend/src/api/<folder>/` first. The research then asks what's missing or awkward
   in the console as it is, and the plan's layouts include "keep the current one, extended".

## 1. Research

Run the local steps yourself and the web research in parallel subagents (web-fetch or
general-purpose), each briefed with the service, what to find and the sources below. Write the
findings into the notes' Research section as they come in.

**Model and coverage.** From the repo root:

```sh
node .claude/skills/custom-console/scripts/digest.ts <service> [--types <CfnNamespace>]
```

It prints the model resources, operations grouped by noun with coverage, each operation's flags
and first doc sentence, and the CloudFormation resource types with whether the release creates
them. `--types` is CloudFormation's namespace when it isn't the service ID
(`CertificateManager` for `acm`). No page may depend on a not-implemented operation (ontology
rule 3); note which ones a console would want.

**Usage.** AWS publishes no per-operation usage, so rank by proxies and say so in the notes:
the service's developer guide and getting-started pages, AWS's SDK code examples
(`awsdocs/aws-doc-sdk-examples`), what the CDK's L2 constructs create (that's what people
deploy here), the CloudFormation resource types, and code search counts
(`gh search code "<OperationName>Command" --limit 1 --json path` and similar) as a rough
signal. Sort operations into core, common and rare. Production-only operations (billing,
quotas, organizations, cross-account) are usually rare for a local emulator.

**Use cases.** AWS Emulator UI's person runs the emulator locally: they inspect what a deployed stack
or their code created, seed test data, trigger a flow and watch what happens, and reset state.
Rank the service's use cases for that person, not for an operator of production.

**How AWS presents it.** The AWS console's pages for the service: navigation, list columns,
detail tabs or sections, create forms, actions. Use the console's user guide pages and their
screenshots.

**How others present it.** The equivalent service's console on Google Cloud and Azure, and local
or desktop tools made for it (a local emulator's web UI, a database or queue browser). Note what
each does better than AWS's console and what's worth taking.

**Probe.** "Implemented" means the release has code for an operation, not that it behaves like
AWS. Write a probe script that runs the core and common operations in a realistic order
(create, list, describe, update, the service's own actions, delete), and run it against a
throwaway emulator:

```sh
.claude/skills/custom-console/scripts/with-emulator.sh 9491 bash <scratchpad>/probe-<service>.sh
```

It starts `aws-emulator` under a temporary HOME on that port, runs the command with the aws CLI
pointed at it (`EMULATOR_CA` and `EMULATOR_ENDPOINT` are set for curl), and stops it. Use a
free port: never 9297 (e2e), nor 9481-9482 (the smoke test). For each operation, record whether
it did what AWS documents, and if not, how it differed: errors, fields ignored or missing,
states that never change, no pagination. Keep the probe script in the notes, so it can run again
on a new release.

**Gate.** Set `Status: plan`, then give the person a short summary: the core operations, the
top use cases, the most useful ideas from AWS and others, and the probe's surprises. Ask them to
correct priorities or add use cases. Stop until they answer.

## 2. Plan

**Operations.** The operations the console calls, by tier, each with the page that calls it,
and those left out with why (rare, not implemented, misbehaves in the probe). Everything left
out stays reachable from the generic console and the catalog (ontology rule 12), so leaving out
is cheap.

**Workflows.** Map the top use cases to workflows, one line each: the person wants to `<goal>`:
`<steps>` (`<operations>`), on `<page>`. Mark async states the console must poll through (as
ACM polls while a certificate is `PENDING_VALIDATION`), and destructive steps, which confirm
first.

**Layouts.** Propose 2 to 5 genuinely different layouts. For each:

- its pages, their routes (siblings under `/<service>/…`) and their labels in the left panel
- an ASCII sketch of its main page, and of the detail page if it has one
- which workflows it serves well and which it makes awkward
- the existing console it most resembles, so it reuses known patterns: a list and a detail page
  with dialogs (ACM, RDS), several top-level pages (IAM, WAF, CloudFront), settings described as
  data (S3's `settings/specs.ts`), a log or event stream (CloudWatch Logs, CloudTrail)
- its rough size in files, and anything it needs that doesn't exist yet (a shadcn component to
  add with `just dev-add-ui`, a new domain term)

Recommend one. Present them with AskUserQuestion, a layout per option, each with its sketch as
the option's `preview`.

Also list what Build will need permission for: the `@aws-sdk/client-<service>` package (CLAUDE.md
requires asking before adding any package), and any new term or rule for the ontology.

**Gate.** Record the decision in the notes (layout, changes asked for, date, approvals), set
`Status: build`, and stop until the person has picked a layout and approved the package.

## 3. Build

Follow the decided layout and the patterns of the console it resembles. Read that console's
files before writing new ones, so names, structure and comments match. In order:

1. **SDK types.** Add `@aws-sdk/client-<service>` to `src/engine/package.json`'s
   devDependencies, pinned to the exact version the other `@aws-sdk/client-*` packages use.
   Install with `npm install --before=<two weeks ago>` in `src/engine`, then run `just build`
   (Nix reads the new lockfile as is). Add the namespace to `src/engine/src/sdk.ts`, sorted.
2. **Calls.** `src/frontend/src/api/<folder>/client.ts`: each call through
   `sdkCall<Svc.XInput, Svc.XOutput>` with `Jsonified` inputs, mapping outputs to the console's
   own types (as `api/acm/client.ts` does). Member names as the model has them. A client calls
   its own service only: what it needs of another (a queue's policy, a role, a function's
   mappings) goes through that service's client, added there if missing, and pure helpers it
   uses live under `api/`, never `features/`. Policy documents are built, read and extended
   with `api/iam/policies.ts` (`withStatements`, `parseStatements`, `serviceTrustPolicy`), and
   ARNs read with `lib/arn.ts` (`arnName`, `arnAccount`; Lambda's `lambdaFunctionName`).
   `queries.ts` beside it: a key factory (`<folder>Keys`, with `all: ["<folder>", instance]`),
   one hook per read, mutations through `useChange(fn, …keys)` (`api/queries.ts`) naming what
   they make stale, polling only while a state is transitional. Another service's queries are
   refreshed through its exported key factory, never a key typed out by hand.
3. **Pages.** `src/frontend/src/features/<folder>/`: every page opens with `PageBreadcrumb`,
   then a heading and its actions. A page reads its instance with `useInstance()`, always a
   string (`App` shows pages only while the instance answers), so it needs no guard. Lists show `ListSkeleton` (`components/list-skeleton.tsx`)
   while pending, `<CallFailed error={…}>Couldn't list …</CallFailed>`
   (`components/call-failed.tsx`, which words every failed call the same way, a 501 included)
   on error, and `Empty` when there's nothing. Create and edit dialogs use `useFormDialog` and
   `<FormDialog>` (`components/form-dialog.tsx`): the hook resets the form on open or close
   and closes once `save` succeeds; the component is the usual trigger, title, fields, error
   and submit button. A dialog with another footer keeps its own JSX on the hook alone. Destructive actions use `ConfirmDelete` or `ConfirmButton`.
   Forms for nested inputs can use `components/shape-field.tsx`. Components come from
   `components/ui/` (shadcn on UI SDK; see `.claude/skills/ui-sdk` and
   `node_modules/@ui-sdk/react/docs/`). Plain logic (parsing, validation, grouping) goes in plain
   `.ts` files, tested in `src/frontend/test/` with `node:test`.
4. **Wiring.** Routes in `src/frontend/src/router.tsx`. In `features/service-views.ts`: each
   page's path in `ServicePage["path"]`, and an entry with the service ID, label, a `lucide-react`
   icon and its pages.
5. **Smoke test.** In `src/desktop/test/smoke.mjs`: the service in `usedServices` (ID, label,
   category, pages), and a step that drives the main workflow end to end, ending in `shot()`.
6. **Docs.** Add the service to CLAUDE.md's list of custom consoles. Fill the notes' Build
   section and set `Status: done (iteration <n>)`.

Every new behavior gets a test that fails without it: a unit test for plain logic, and the smoke
step for the pages.

**Verify**, and report each check with its result; never claim one that didn't run:

- `just verify` (formatting, lints, type-checks, engine and UI unit tests)
- `just test-smoke 9483` (a spare port; it uses that port and the next), then look at the
  screenshots in `.aws-emulator-ui/smoke/`, the new console's especially, in light and dark if the step
  shows both
- `just build`, since the engine's npm dependencies changed
- `just check` before calling it done

## Iterating

Re-run with a phase to revisit it: `/custom-console <service> research` after a new release (run
the probe again and note what changed), `/custom-console <service> plan` to rethink the layout,
`/custom-console <service> build` to continue building. Each pass adds a line to the notes'
Iterations section: the date, what changed and why.
