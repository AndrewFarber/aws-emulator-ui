// Secrets Manager: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import type { SecretsManager } from "../sdk"
import { secretDetails, secretValue, secretVersion, toSecret } from "./map"

/** A secret, as the list shows it. */
export type Secret = {
  name: string
  arn: string
  description?: string
  lastChanged?: string
  /** When deletion was requested; set while the secret is scheduled for deletion. */
  deleted?: string
}

/** A secret's details, from DescribeSecret. Its value is never part of them. */
export type SecretDetails = Secret & {
  created?: string
  lastAccessed?: string
  kmsKeyId?: string
  tags: { key: string; value: string }[]
}

/** One version of a secret's value, without the value. */
export type SecretVersion = { id: string; stages: string[]; created?: string }

/** A secret's value: text, or binary, of which the UI shows only the size. */
export type SecretValue = {
  versionId: string
  text?: string
  /** The size of a binary value, in bytes. */
  binaryBytes?: number
}

/** How a deletion goes: after a recovery window (7 to 30 days), or at once. */
export type SecretDeletion = { recoveryDays: number } | { force: true }

export const secretsManager = {
  /** Every secret, including those scheduled for deletion, by name. */
  listSecrets: async (instance: string): Promise<Secret[]> => {
    const secrets: Secret[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SecretsManager.ListSecretsRequest,
        SecretsManager.ListSecretsResponse
      >(instance, "secretsmanager", "ListSecrets", {
        IncludePlannedDeletion: true,
        MaxResults: 100,
        ...(token ? { NextToken: token } : {}),
      })
      for (const entry of output.SecretList ?? []) secrets.push(toSecret(entry))
      token = output.NextToken
    } while (token)
    return secrets.sort((a, b) => a.name.localeCompare(b.name))
  },

  describeSecret: async (instance: string, name: string): Promise<SecretDetails> => {
    const output = await sdkCall<
      SecretsManager.DescribeSecretRequest,
      SecretsManager.DescribeSecretResponse
    >(instance, "secretsmanager", "DescribeSecret", { SecretId: name })
    return secretDetails(output)
  },

  /** Every version of a secret, newest first, including those with no stage left. */
  listVersions: async (instance: string, name: string): Promise<SecretVersion[]> => {
    const versions: SecretVersion[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SecretsManager.ListSecretVersionIdsRequest,
        SecretsManager.ListSecretVersionIdsResponse
      >(instance, "secretsmanager", "ListSecretVersionIds", {
        SecretId: name,
        IncludeDeprecated: true,
        MaxResults: 100,
        ...(token ? { NextToken: token } : {}),
      })
      for (const v of output.Versions ?? []) versions.push(secretVersion(v))
      token = output.NextToken
    } while (token)
    return versions.sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""))
  },

  /** The current (AWSCURRENT) value. Call it only when a person asks to see it. */
  getValue: async (instance: string, name: string): Promise<SecretValue> => {
    const output = await sdkCall<
      SecretsManager.GetSecretValueRequest,
      SecretsManager.GetSecretValueResponse
    >(instance, "secretsmanager", "GetSecretValue", { SecretId: name })
    return secretValue(output)
  },

  /** Creates a secret with a text value; no KMS key ID means the default key. */
  createSecret: (
    instance: string,
    secret: { name: string; description?: string; value: string; kmsKeyId?: string },
  ) =>
    sdkCall<SecretsManager.CreateSecretRequest, SecretsManager.CreateSecretResponse>(
      instance,
      "secretsmanager",
      "CreateSecret",
      {
        Name: secret.name,
        SecretString: secret.value,
        ...(secret.description ? { Description: secret.description } : {}),
        ...(secret.kmsKeyId ? { KmsKeyId: secret.kmsKeyId } : {}),
      },
    ),

  /** Stores a new value, which becomes the AWSCURRENT version. */
  putValue: (instance: string, name: string, value: string) =>
    sdkCall<SecretsManager.PutSecretValueRequest, SecretsManager.PutSecretValueResponse>(
      instance,
      "secretsmanager",
      "PutSecretValue",
      { SecretId: name, SecretString: value },
    ),

  deleteSecret: (instance: string, name: string, deletion: SecretDeletion) =>
    sdkCall<SecretsManager.DeleteSecretRequest, SecretsManager.DeleteSecretResponse>(
      instance,
      "secretsmanager",
      "DeleteSecret",
      {
        SecretId: name,
        ...("force" in deletion
          ? { ForceDeleteWithoutRecovery: true }
          : { RecoveryWindowInDays: deletion.recoveryDays }),
      },
    ),

  /** Cancels a scheduled deletion. */
  restoreSecret: (instance: string, name: string) =>
    sdkCall<SecretsManager.RestoreSecretRequest, SecretsManager.RestoreSecretResponse>(
      instance,
      "secretsmanager",
      "RestoreSecret",
      { SecretId: name },
    ),
}
