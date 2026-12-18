// Secrets Manager: its outputs, as they cross in a call, in the shapes its console
// works with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { Jsonified, SecretsManager } from "../sdk"
import type { Secret, SecretDetails, SecretValue, SecretVersion } from "./client"

/** The members a secret's list entry shares with DescribeSecret's output. */
type SecretListEntry = Jsonified<
  Pick<
    SecretsManager.SecretListEntry,
    "Name" | "ARN" | "Description" | "LastChangedDate" | "DeletedDate"
  >
>

/** The list's view of a secret, from ListSecrets or DescribeSecret. */
export function toSecret(entry: SecretListEntry): Secret {
  return {
    name: entry.Name ?? "",
    arn: entry.ARN ?? "",
    description: entry.Description,
    lastChanged: entry.LastChangedDate,
    deleted: entry.DeletedDate,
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
    kmsKeyId: output.KmsKeyId,
    tags: (output.Tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })),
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

/** A secret's value, from GetSecretValue: its text, or a binary value's size. */
export function secretValue(output: Jsonified<SecretsManager.GetSecretValueResponse>): SecretValue {
  return {
    versionId: output.VersionId ?? "",
    text: output.SecretString,
    binaryBytes: output.SecretBinary ? base64Bytes(output.SecretBinary) : undefined,
  }
}
