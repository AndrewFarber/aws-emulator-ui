// Regions (ontology: instance, region, global service; rule 16). Every call
// names its region and is signed for exactly that one. The app offers AWS's
// commercial regions, and calls a global service in its home region.

import { EngineError } from "../errors.ts"
import type { ServiceID } from "../protocol.ts"

/** AWS's commercial regions, the ones the app offers, sorted by name. */
export const regions: readonly string[] = [
  "af-south-1",
  "ap-east-1",
  "ap-east-2",
  "ap-northeast-1",
  "ap-northeast-2",
  "ap-northeast-3",
  "ap-south-1",
  "ap-south-2",
  "ap-southeast-1",
  "ap-southeast-2",
  "ap-southeast-3",
  "ap-southeast-4",
  "ap-southeast-5",
  "ap-southeast-6",
  "ap-southeast-7",
  "ca-central-1",
  "ca-west-1",
  "eu-central-1",
  "eu-central-2",
  "eu-north-1",
  "eu-south-1",
  "eu-south-2",
  "eu-west-1",
  "eu-west-2",
  "eu-west-3",
  "il-central-1",
  "me-central-1",
  "me-south-1",
  "mx-central-1",
  "sa-east-1",
  "us-east-1",
  "us-east-2",
  "us-west-1",
  "us-west-2",
]

/**
 * The global services and their home regions: a service whose data every
 * region shares, called in that one region whichever region the instance is
 * in. A hand list, sorted by service ID; a test checks each is in the shipped
 * catalog.
 */
export const homeRegions: Readonly<Record<ServiceID, string>> = {
  account: "us-east-1",
  budgets: "us-east-1",
  cloudfront: "us-east-1",
  cloudfrontkeyvaluestore: "us-east-1",
  costexplorer: "us-east-1",
  globalaccelerator: "us-west-2",
  health: "us-east-1",
  iam: "us-east-1",
  networkmanager: "us-west-2",
  organizations: "us-east-1",
  route53: "us-east-1",
  route53domains: "us-east-1",
  route53recoverycontrolconfig: "us-west-2",
  shield: "us-east-1",
  support: "us-east-1",
  waf: "us-east-1",
}

/** Where a service is called: its home region if it's global, else the instance's region. */
export function regionFor(service: ServiceID, region: string): string {
  return homeRegions[service] ?? region
}

/** A region's shape: "eu-west-1", "ap-southeast-7", "us-gov-west-1". */
const regionPattern = /^[a-z]{2}(-[a-z]+)+-\d{1,2}$/

/**
 * Returns region when it looks like one, and refuses anything else. A region
 * is written into the deploy worker's config file, so it mustn't carry
 * anything but a region's letters, digits and dashes.
 */
export function checkRegion(region: unknown): string {
  if (typeof region !== "string" || !regionPattern.test(region)) {
    throw new EngineError("invalid", `${JSON.stringify(region)} is not a region`)
  }
  return region
}
