// A service's model, digested for planning a custom console: its operations
// grouped by noun with their coverage, its model resources, and the
// CloudFormation resource types that look like its own.
//
// Usage (from the repo root):
//   node .claude/skills/custom-console/scripts/digest.ts <service> [--types <Namespace>] [--release <release>]
//
// <service> is the catalog's service ID (`acm`, `wafv2`). --types names the
// CloudFormation namespace when it isn't the service ID (`CertificateManager`
// for acm). --release defaults to the newest catalog.

import { join } from "node:path"
import { parseArgs } from "node:util"

import { CatalogStore } from "../../../../src/engine/src/catalog/store.ts"

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    types: { type: "string" },
    release: { type: "string" },
  },
})

const service = positionals[0]
if (service === undefined) {
  console.error("usage: digest.ts <service> [--types <Namespace>] [--release <release>]")
  process.exit(2)
}

const catalogs = join(import.meta.dirname, "../../../../src/engine/catalogs")
const store = new CatalogStore(catalogs)
const release = values.release ?? store.catalogFor(undefined)
const description = await store.describeService(release, service)

/** The first sentence of an operation's docs, for a one-line summary. */
function firstSentence(docs: string | undefined): string {
  if (docs === undefined) {
    return ""
  }
  const flat = docs.replace(/\s+/g, " ").trim()
  const end = flat.search(/\.(\s|$)/)
  const sentence = end === -1 ? flat : flat.slice(0, end + 1)
  return sentence.length > 140 ? `${sentence.slice(0, 137)}...` : sentence
}

/** An operation's verb and noun: "ListCertificates" is "List" and "Certificate". */
function verbAndNoun(operation: string): { verb: string; noun: string } {
  const words = operation.match(/[A-Z][a-z0-9]*|[A-Z]+(?![a-z])/g) ?? [operation]
  const verb = words[0] ?? operation
  const plural = words.slice(1).join("")
  const noun = plural.replace(/ies$/, "y").replace(/(ss|[^s])s$/, "$1") || "(service)"
  return { verb, noun }
}

const implemented = description.operations.filter((op) => op.implemented).length
console.log(`# ${description.service}: ${description.name}`)
console.log(
  `release ${description.catalog}, ${description.protocol}, API ${description.apiVersion}`,
)
console.log(`${description.operations.length} operations, ${implemented} implemented`)
console.log()

console.log("## Model resources")
if (description.resources.length === 0) {
  console.log("(the model binds none)")
}
for (const resource of description.resources) {
  const lifecycle = ["create", "put", "read", "update", "delete", "list"] as const
  const parts = lifecycle
    .filter((step) => resource[step] !== undefined)
    .map((step) => `${step}=${resource[step]}`)
  console.log(`- ${resource.name} (${Object.keys(resource.identifiers).join(", ")})`)
  console.log(`  ${parts.join(" ")}`)
  if (resource.operations.length > 0) {
    console.log(`  other: ${resource.operations.join(", ")}`)
  }
}
console.log()

const byNoun = new Map<string, string[]>()
for (const op of description.operations) {
  const { noun } = verbAndNoun(op.name)
  const mark = op.implemented ? "" : " (not implemented)"
  byNoun.set(noun, [...(byNoun.get(noun) ?? []), `${op.name}${mark}`])
}
console.log("## Operations by noun")
for (const [noun, operations] of [...byNoun].sort(([a], [b]) => a.localeCompare(b))) {
  console.log(`- ${noun}: ${operations.join(", ")}`)
}
console.log()

console.log("## Operations")
for (const op of description.operations) {
  const flags = [
    op.implemented ? undefined : "NOT IMPLEMENTED",
    op.readonly ? "readonly" : undefined,
    op.pagination ? "paginated" : undefined,
  ].filter((flag) => flag !== undefined)
  const suffix = flags.length > 0 ? ` [${flags.join(", ")}]` : ""
  console.log(`- ${op.name}${suffix}: ${firstSentence(op.docs)}`)
}
console.log()

const namespace = (values.types ?? service).toLowerCase()
const types = (await store.resourceTypes(release)).resourceTypes.filter(
  (coverage) => coverage.resourceType.split("::")[1]?.toLowerCase() === namespace,
)
console.log(`## Resource types (AWS::${values.types ?? service}::*, any case)`)
if (types.length === 0) {
  console.log("(none matched; pass --types with CloudFormation's namespace)")
}
for (const coverage of types) {
  console.log(`- ${coverage.resourceType}${coverage.created ? "" : " (not created)"}`)
}
