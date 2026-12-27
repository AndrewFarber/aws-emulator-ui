// Secrets Manager: its outputs, as they cross in a call, in the shapes its console
// works with. Plain functions, no React, so `just test-frontend` tests them under plain Node.

import type { Jsonified, SecretsManager } from "../sdk"
import type {
  Secret,
  SecretDetails,
  SecretRotation,
  SecretTag,
  SecretValue,
  SecretVersion,
} from "./client"

/** The members a secret's list entry shares with DescribeSecret's output. */
type SecretListEntry = Jsonified<
  Pick<
    SecretsManager.SecretListEntry,
    | "Name"
    | "ARN"
    | "Description"
    | "LastChangedDate"
    | "DeletedDate"
    | "KmsKeyId"
    | "Tags"
    | "OwningService"
    | "RotationEnabled"
  >
>

/** Tags as the console shows them; a tag with no value has an empty one. */
function toTags(tags: Jsonified<SecretsManager.Tag>[]): SecretTag[] {
  return tags.map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }))
}

/** A secret as the list shows it, from ListSecrets or DescribeSecret. */
export function toSecret(entry: SecretListEntry): Secret {
  return {
    name: entry.Name ?? "",
    arn: entry.ARN ?? "",
    description: entry.Description,
    lastChanged: entry.LastChangedDate,
    deleted: entry.DeletedDate,
    kmsKeyId: entry.KmsKeyId,
    tags: toTags(entry.Tags ?? []),
    owningService: entry.OwningService,
    rotationEnabled: entry.RotationEnabled === true,
  }
}

/** How a secret rotates, from DescribeSecret: its function and schedule. */
function toRotation(output: Jsonified<SecretsManager.DescribeSecretResponse>): SecretRotation {
  const rules = output.RotationRules
  return {
    enabled: output.RotationEnabled === true,
    lambdaArn: output.RotationLambdaARN,
    afterDays: rules?.AutomaticallyAfterDays,
    schedule: rules?.ScheduleExpression,
    duration: rules?.Duration,
    lastRotated: output.LastRotatedDate,
    nextRotation: output.NextRotationDate,
  }
}

/** A secret's details, from DescribeSecret. */
export function secretDetails(
  output: Jsonified<SecretsManager.DescribeSecretResponse>,
): SecretDetails {
  return {
    ...toSecret(output),
    created: output.CreatedDate,
    lastAccessed: output.LastAccessedDate,
    rotation: toRotation(output),
  }
}

/** One version of a secret, from ListSecretVersionIds. */
export function secretVersion(
  version: Jsonified<SecretsManager.SecretVersionsListEntry>,
): SecretVersion {
  return {
    id: version.VersionId ?? "",
    stages: version.VersionStages ?? [],
    created: version.CreatedDate,
  }
}

/** The number of bytes a base64 string decodes to. */
export function base64Bytes(base64: string): number {
  return atob(base64).length
}

/** A secret's value, from GetSecretValue: its text, or a binary value as base64. */
export function secretValue(output: Jsonified<SecretsManager.GetSecretValueResponse>): SecretValue {
  return {
    versionId: output.VersionId ?? "",
    text: output.SecretString,
    binary: output.SecretBinary,
    binaryBytes: output.SecretBinary ? base64Bytes(output.SecretBinary) : undefined,
  }
}
