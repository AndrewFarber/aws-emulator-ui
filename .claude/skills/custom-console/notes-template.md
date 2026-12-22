# <Label> console (`<service>`)

Status: research | plan | build | done (iteration <n>)
Release: <release> · Category: <category> · Custom console: none | <pages today>

## Research

### Model

<From digest.ts: operation count and how many are implemented; model resources; the nouns
that matter; resource types and which are not created. List the not-implemented operations a
console would want, since no page may depend on them.>

### Usage

<Operations in tiers, with the evidence for each (docs, SDK examples, CDK constructs, code
search counts). Say plainly that these are proxies: AWS publishes no usage numbers.>

- **Core:** <the operations almost every user of the service calls>
- **Common:** <…>
- **Rare or production-only:** <billing, quotas, org-wide, cross-account; why a local console can skip them>

### Use cases

<What a person running the emulator locally does with this service: inspect what a stack or
app created, seed test data, trigger a flow and watch it, reset state. Each in one line, most
frequent first.>

### How AWS presents it

<The AWS console's pages for it: navigation, list columns, a detail page's tabs or sections,
create forms, actions. Links to the docs or screenshots read.>

### How others present it

<Equivalent consoles (Google Cloud, Azure) and local or desktop tools for the service. What
each does better than AWS's console, and what's worth taking.>

### Probe

<What the release actually did, from with-emulator.sh: per operation tried, as AWS documents
it, or how it differs (errors, fields ignored or missing, states that never change, no
pagination). The probe script itself, so it can run again on a new release.>

## Plan

### Operations

<The operations the console calls, by tier, each with the page that calls it. Out of scope,
each with why.>

### Workflows

<Each as: the person wants to <goal>: <steps> (<operations>), on <page>.>

### Layouts

<2 to 5 options. Each: its pages and routes, the left panel's page labels, an ASCII sketch of
the main page, which workflows it serves well and badly, the existing console it resembles,
and its rough size. Mark the recommended one.>

### Decision

<The layout chosen, any changes asked for, and the date. New terms or rules the ontology
needed, and whether they were approved. The `@aws-sdk/client-*` package, and whether adding
it was approved.>

## Build

<Files added and changed, the smoke test's step, the checks run and their results, and what's
left for the next iteration.>

## Iterations

<One line per pass after the first: date, what changed, why.>
