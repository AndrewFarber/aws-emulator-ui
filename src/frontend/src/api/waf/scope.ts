// Where a WAF scope's calls go (ontology rule 16). Plain functions, so they're
// tested without the engine.

import type { RegionParams } from "../types.ts"
import type { WafScope } from "./client"

/** The region AWS keeps the CloudFront scope in, whichever region the instance is in. */
export const cloudFrontScopeRegion = "us-east-1"

/**
 * Where a scope's calls go: the CloudFront scope's to us-east-1, as AWS
 * requires; the Regional scope's to the instance's region.
 */
export function scopeWhere(where: RegionParams, scope: WafScope): RegionParams {
  return scope === "CLOUDFRONT" ? { ...where, region: cloudFrontScopeRegion } : where
}
