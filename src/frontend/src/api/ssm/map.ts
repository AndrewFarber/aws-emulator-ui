// SSM: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-frontend` tests them under plain Node.

import type { Jsonified, SSM } from "../sdk"
import type {
  ParameterDetails,
  ParameterSummary,
  ParameterTag,
  ParameterVersion,
  ReadParameter,
} from "./client"

/** One entry of DescribeParameters: everything it says of a parameter but its tags and value. */
export function parameterSummary(p: Jsonified<SSM.ParameterMetadata>): ParameterSummary {
  return {
    name: p.Name ?? "",
    type: p.Type ?? "String",
    version: p.Version ?? 0,
    modified: p.LastModifiedDate ?? "",
    modifiedBy: p.LastModifiedUser ?? "",
    description: p.Description ?? "",
    keyId: p.KeyId ?? "",
    tier: p.Tier ?? "",
    dataType: p.DataType ?? "",
    allowedPattern: p.AllowedPattern ?? "",
    policies: (p.Policies ?? []).map((policy) => policy.PolicyType ?? "").filter(Boolean),
    arn: p.ARN ?? "",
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
    labels: v.Labels ?? [],
    keyId: v.KeyId ?? "",
  }
}

/**
 * The values GetParameters returned, by name, for the list. A SecureString's
 * is left out: read without decryption it is ciphertext, which the UI never shows.
 */
export function listedValues(parameters: Jsonified<SSM.Parameter>[]): Record<string, string> {
  const values: Record<string, string> = {}
  for (const p of parameters) {
    if (p.Name && p.Type !== "SecureString") values[p.Name] = p.Value ?? ""
  }
  return values
}

/**
 * A parameter as GetParametersByPath returned it. A SecureString read without
 * decryption has no value here: it is ciphertext, which the UI never shows.
 */
export function readParameter(p: Jsonified<SSM.Parameter>, decrypted: boolean): ReadParameter {
  const type = p.Type ?? "String"
  const hidden = type === "SecureString" && !decrypted
  return { name: p.Name ?? "", type, value: hidden ? "" : (p.Value ?? ""), hidden }
}

/** A parameter's tags, from ListTagsForResource, by key. */
export function parameterTags(tags: Jsonified<SSM.Tag>[]): ParameterTag[] {
  return tags
    .map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }))
    .sort((a, b) => a.key.localeCompare(b.key))
}
