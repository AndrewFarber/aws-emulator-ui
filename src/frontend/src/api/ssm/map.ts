// SSM: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { Jsonified, SSM } from "../sdk"
import type { ParameterDetails, ParameterSummary, ParameterVersion } from "./client"

/** One entry of DescribeParameters, as the list shows it. */
export function parameterSummary(p: Jsonified<SSM.ParameterMetadata>): ParameterSummary {
  return {
    name: p.Name ?? "",
    type: p.Type ?? "String",
    version: p.Version ?? 0,
    modified: p.LastModifiedDate ?? "",
  }
}

/** A parameter's current version, from GetParameter. */
export function parameterDetails(p: Jsonified<SSM.Parameter>): ParameterDetails {
  return {
    name: p.Name ?? "",
    type: p.Type ?? "String",
    value: p.Value ?? "",
    version: p.Version ?? 0,
    arn: p.ARN ?? "",
    dataType: p.DataType ?? "",
    modified: p.LastModifiedDate ?? "",
  }
}

/** One version of a parameter, from GetParameterHistory. */
export function parameterVersion(v: Jsonified<SSM.ParameterHistory>): ParameterVersion {
  return {
    version: v.Version ?? 0,
    type: v.Type ?? "String",
    value: v.Value ?? "",
    description: v.Description ?? "",
    modified: v.LastModifiedDate ?? "",
    modifiedBy: v.LastModifiedUser ?? "",
  }
}
