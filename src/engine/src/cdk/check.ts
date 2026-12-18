// Lists what an assembly needs from a release: every resource in its stack
// templates, nested stacks included, with whether the release creates its
// resource type.

import { readFileSync } from "node:fs"
import { relative, sep } from "node:path"

import { EngineError } from "../errors.ts"
import type { CheckedResource, ResourceTypeCoverage } from "../protocol.ts"
import { findTemplates, parseJson } from "./strip.ts"

/** The resource type every custom resource is (docs/ontology.md). */
export const customResourceType = "AWS::CloudFormation::CustomResource"

const customType = /^(Custom::.+|AWS::CloudFormation::CustomResource)$/

/**
 * Every resource in the assembly's templates. A Custom:: type is looked up as
 * the custom resource type. Resources come not created first, then those with
 * no catalog, then created; within each, by template and logical ID.
 */
export function checkAssembly(
  assembly: string,
  coverageOf: (resourceType: string) => ResourceTypeCoverage | undefined,
): CheckedResource[] {
  const templates = findTemplates(assembly)
  if (templates.length === 0) {
    throw new EngineError("invalid", `${assembly} has no stack templates (*.template.json)`)
  }
  const checked: CheckedResource[] = []
  for (const path of templates) {
    const template = relative(assembly, path).split(sep).join("/")
    const parsed = parseJson(readFileSync(path, "utf8")) as { Resources?: Record<string, unknown> }
    for (const [logicalId, raw] of Object.entries(parsed.Resources ?? {})) {
      const resource = (raw ?? {}) as { Type?: string; Metadata?: Record<string, unknown> }
      const type = resource.Type ?? ""
      const lookup = customType.test(type) ? customResourceType : type
      const coverage = coverageOf(lookup)
      const path = resource.Metadata?.["aws:cdk:path"]
      checked.push({
        template,
        logicalId,
        ...(typeof path === "string" ? { path } : {}),
        type,
        custom: lookup === customResourceType,
        ...(coverage ? { created: coverage.created } : {}),
      })
    }
  }
  return checked.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      a.template.localeCompare(b.template) ||
      a.logicalId.localeCompare(b.logicalId),
  )
}

/** Not created first, then unknown (no catalog), then created. */
function rank(resource: CheckedResource): number {
  if (resource.created === false) return 0
  if (resource.created === undefined) return 1
  return 2
}

/** The coverage lookup for a release's resource types: a type it doesn't list isn't created. */
export function coverageLookup(
  resourceTypes: ResourceTypeCoverage[] | undefined,
): (resourceType: string) => ResourceTypeCoverage | undefined {
  if (!resourceTypes || resourceTypes.length === 0) {
    return () => undefined
  }
  const byName = new Map(resourceTypes.map((coverage) => [coverage.resourceType, coverage]))
  return (resourceType) => byName.get(resourceType) ?? { resourceType, created: false }
}
