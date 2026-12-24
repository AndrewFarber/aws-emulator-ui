// Secrets Manager: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { RegionParams } from "@/api/types"
import { sdkCall } from "../client"
import type { SecretsManager } from "../sdk"
import { secretDetails, secretValue, secretVersion, toSecret } from "./map"
import { waitUntilUnlisted } from "./unlisted"

/** A tag on a secret. */
export type SecretTag = { key: string; value: string }

/** A secret, as the list shows it. */
export type Secret = {
  name: string
  arn: string
  description?: string
  lastChanged?: string
  /** When deletion was requested; set while the secret is scheduled for deletion. */
  deleted?: string
  /** The KMS key that encrypts it; unset for the default key, aws/secretsmanager. */
  kmsKeyId?: string
  tags: SecretTag[]
  /** The service that created and manages it, such as rds; unset for most secrets. */
  owningService?: string
  rotationEnabled: boolean
}

/** How a secret rotates: the Lambda function that rotates it, and when. */
export type SecretRotation = {
  enabled: boolean
  lambdaArn?: string
  /** Rotate this many days after the last rotation. */
  afterDays?: number
  /** A rate() or cron() expression, instead of afterDays. */
  schedule?: string
  /** How long each rotation window lasts, such as 3h. */
  duration?: string
  lastRotated?: string
  nextRotation?: string
}

/** A secret's details, from DescribeSecret. Its value is never part of them. */
export type SecretDetails = Secret & {
  created?: string
  lastAccessed?: string
  rotation: SecretRotation
}

/** One version of a secret's value, without the value. */
export type SecretVersion = { id: string; stages: string[]; created?: string }

/** A secret's value: text, or binary as base64. */
export type SecretValue = {
  versionId: string
  text?: string
  /** A binary value, as base64. */
  binary?: string
  /** The size of a binary value, in bytes. */
  binaryBytes?: number
}

/** How a deletion goes: after a recovery window (7 to 30 days), or at once. */
export type SecretDeletion = { recoveryDays: number } | { force: true }

/** What a new secret has; no KMS key ID means the default key. */
export type NewSecret = {
  name: string
  description?: string
  value: string
  kmsKeyId?: string
  tags: SecretTag[]
}

/** A staging label's move between versions (UpdateSecretVersionStage). */
export type StageMove = {
  stage: string
  /** The version that gets the label; unset to only remove it. */
  to?: string
  /** The version that has the label now, if one has it. */
  from?: string
}

/** What GetRandomPassword makes: its length and the characters it leaves out or needs. */
export type PasswordOptions = {
  length: number
  excludeCharacters: string
  excludeNumbers: boolean
  excludePunctuation: boolean
  excludeUppercase: boolean
  excludeLowercase: boolean
  includeSpace: boolean
  requireEachIncludedType: boolean
}

/** A rotation to set up: the function that rotates, and when (days or an expression). */
export type RotationSetup = {
  lambdaArn: string
  afterDays?: number
  schedule?: string
  duration?: string
  rotateImmediately: boolean
}

export const secretsManager = {
  /** Every secret, including those scheduled for deletion, by name. */
  listSecrets: async (where: RegionParams): Promise<Secret[]> => {
    const secrets: Secret[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SecretsManager.ListSecretsRequest,
        SecretsManager.ListSecretsResponse
      >(where, "secretsmanager", "ListSecrets", {
        IncludePlannedDeletion: true,
        MaxResults: 100,
        ...(token ? { NextToken: token } : {}),
      })
      for (const entry of output.SecretList ?? []) secrets.push(toSecret(entry))
      token = output.NextToken
    } while (token)
    return secrets.sort((a, b) => a.name.localeCompare(b.name))
  },

  describeSecret: async (where: RegionParams, name: string): Promise<SecretDetails> => {
    const output = await sdkCall<
      SecretsManager.DescribeSecretRequest,
      SecretsManager.DescribeSecretResponse
    >(where, "secretsmanager", "DescribeSecret", { SecretId: name })
    return secretDetails(output)
  },

  /** Every version of a secret, newest first, including those with no stage left. */
  listVersions: async (where: RegionParams, name: string): Promise<SecretVersion[]> => {
    const versions: SecretVersion[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SecretsManager.ListSecretVersionIdsRequest,
        SecretsManager.ListSecretVersionIdsResponse
      >(where, "secretsmanager", "ListSecretVersionIds", {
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

  /**
   * A version's value: the current one (AWSCURRENT) unless a version ID is
   * given. Call it only when a person asks to see it.
   */
  getValue: async (where: RegionParams, name: string, versionId?: string): Promise<SecretValue> => {
    const output = await sdkCall<
      SecretsManager.GetSecretValueRequest,
      SecretsManager.GetSecretValueResponse
    >(where, "secretsmanager", "GetSecretValue", {
      SecretId: name,
      ...(versionId ? { VersionId: versionId } : {}),
    })
    return secretValue(output)
  },

  /** Creates a secret with a text value; no KMS key ID means the default key. */
  createSecret: (where: RegionParams, secret: NewSecret) =>
    sdkCall<SecretsManager.CreateSecretRequest, SecretsManager.CreateSecretResponse>(
      where,
      "secretsmanager",
      "CreateSecret",
      {
        Name: secret.name,
        SecretString: secret.value,
        ...(secret.description ? { Description: secret.description } : {}),
        ...(secret.kmsKeyId ? { KmsKeyId: secret.kmsKeyId } : {}),
        ...(secret.tags.length > 0
          ? { Tags: secret.tags.map((t) => ({ Key: t.key, Value: t.value })) }
          : {}),
      },
    ),

  /** Stores a new value, which becomes the AWSCURRENT version. */
  putValue: (where: RegionParams, name: string, value: string) =>
    sdkCall<SecretsManager.PutSecretValueRequest, SecretsManager.PutSecretValueResponse>(
      where,
      "secretsmanager",
      "PutSecretValue",
      { SecretId: name, SecretString: value },
    ),

  /**
   * Changes a secret's description and, when given, its KMS key. Without a
   * value this makes no new version.
   */
  updateDetails: (
    where: RegionParams,
    name: string,
    details: { description: string; kmsKeyId?: string },
  ) =>
    sdkCall<SecretsManager.UpdateSecretRequest, SecretsManager.UpdateSecretResponse>(
      where,
      "secretsmanager",
      "UpdateSecret",
      {
        SecretId: name,
        Description: details.description,
        ...(details.kmsKeyId ? { KmsKeyId: details.kmsKeyId } : {}),
      },
    ),

  /** Adds tags, or changes the values of tags it has. */
  tagSecret: (where: RegionParams, name: string, tags: SecretTag[]) =>
    sdkCall<SecretsManager.TagResourceRequest, object>(where, "secretsmanager", "TagResource", {
      SecretId: name,
      Tags: tags.map((t) => ({ Key: t.key, Value: t.value })),
    }),

  /** Removes tags by key. */
  untagSecret: (where: RegionParams, name: string, keys: string[]) =>
    sdkCall<SecretsManager.UntagResourceRequest, object>(where, "secretsmanager", "UntagResource", {
      SecretId: name,
      TagKeys: keys,
    }),

  /** Moves a staging label to a version, off a version, or both. */
  moveStage: (where: RegionParams, name: string, move: StageMove) =>
    sdkCall<
      SecretsManager.UpdateSecretVersionStageRequest,
      SecretsManager.UpdateSecretVersionStageResponse
    >(where, "secretsmanager", "UpdateSecretVersionStage", {
      SecretId: name,
      VersionStage: move.stage,
      ...(move.to ? { MoveToVersionId: move.to } : {}),
      ...(move.from ? { RemoveFromVersionId: move.from } : {}),
    }),

  /** A random password, made by Secrets Manager; nothing is stored. */
  randomPassword: async (where: RegionParams, options: PasswordOptions): Promise<string> => {
    const output = await sdkCall<
      SecretsManager.GetRandomPasswordRequest,
      SecretsManager.GetRandomPasswordResponse
    >(where, "secretsmanager", "GetRandomPassword", {
      PasswordLength: options.length,
      ...(options.excludeCharacters ? { ExcludeCharacters: options.excludeCharacters } : {}),
      ExcludeNumbers: options.excludeNumbers,
      ExcludePunctuation: options.excludePunctuation,
      ExcludeUppercase: options.excludeUppercase,
      ExcludeLowercase: options.excludeLowercase,
      IncludeSpace: options.includeSpace,
      RequireEachIncludedType: options.requireEachIncludedType,
    })
    if (output.RandomPassword === undefined) {
      throw new Error("GetRandomPassword returned no password")
    }
    return output.RandomPassword
  },

  /** Sets up rotation (a function and a schedule), or with none rotates now as configured. */
  rotateSecret: (where: RegionParams, name: string, setup?: RotationSetup) =>
    sdkCall<SecretsManager.RotateSecretRequest, SecretsManager.RotateSecretResponse>(
      where,
      "secretsmanager",
      "RotateSecret",
      setup
        ? {
            SecretId: name,
            RotationLambdaARN: setup.lambdaArn,
            RotationRules: {
              ...(setup.afterDays !== undefined ? { AutomaticallyAfterDays: setup.afterDays } : {}),
              ...(setup.schedule ? { ScheduleExpression: setup.schedule } : {}),
              ...(setup.duration ? { Duration: setup.duration } : {}),
            },
            RotateImmediately: setup.rotateImmediately,
          }
        : { SecretId: name },
    ),

  /** Turns rotation off, cancelling one in progress. */
  cancelRotation: (where: RegionParams, name: string) =>
    sdkCall<SecretsManager.CancelRotateSecretRequest, SecretsManager.CancelRotateSecretResponse>(
      where,
      "secretsmanager",
      "CancelRotateSecret",
      { SecretId: name },
    ),

  /** The resource policy's JSON text, or undefined when the secret has none. */
  getResourcePolicy: async (where: RegionParams, name: string): Promise<string | undefined> => {
    const output = await sdkCall<
      SecretsManager.GetResourcePolicyRequest,
      SecretsManager.GetResourcePolicyResponse
    >(where, "secretsmanager", "GetResourcePolicy", { SecretId: name })
    return output.ResourcePolicy
  },

  /** Deletes a secret; a forced deletion also waits until the list no longer has it. */
  deleteSecret: async (where: RegionParams, name: string, deletion: SecretDeletion) => {
    await sdkCall<SecretsManager.DeleteSecretRequest, SecretsManager.DeleteSecretResponse>(
      where,
      "secretsmanager",
      "DeleteSecret",
      {
        SecretId: name,
        ...("force" in deletion
          ? { ForceDeleteWithoutRecovery: true }
          : { RecoveryWindowInDays: deletion.recoveryDays }),
      },
    )
    if (!("force" in deletion)) return
    const listNames = async () => (await secretsManager.listSecrets(where)).map((s) => s.name)
    const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
    await waitUntilUnlisted(name, listNames, sleep)
  },

  /** Cancels a scheduled deletion. */
  restoreSecret: (where: RegionParams, name: string) =>
    sdkCall<SecretsManager.RestoreSecretRequest, SecretsManager.RestoreSecretResponse>(
      where,
      "secretsmanager",
      "RestoreSecret",
      { SecretId: name },
    ),
}
