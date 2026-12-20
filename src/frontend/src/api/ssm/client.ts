// SSM: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console (Parameter Store) works with.

import { batches, tagChanges } from "@/features/ssm/values"
import { sdkCall } from "../client"
import type { SSM } from "../sdk"
import {
  listedValues,
  parameterDetails,
  parameterSummary,
  parameterTags,
  parameterVersion,
  readParameter,
} from "./map"

/** AWS Systems Manager's service ID; Parameter Store is part of its API. */
const ssmService = "ssm"

/** The three types of an SSM parameter. */
export const parameterTypes = ["String", "StringList", "SecureString"] as const

export type ParameterType = (typeof parameterTypes)[number]

/**
 * A parameter as DescribeParameters lists it: everything but its tags and its
 * value, which DescribeParameters never returns. Empty strings for what it left out.
 */
export type ParameterSummary = {
  name: string
  type: ParameterType
  version: number
  modified: string
  modifiedBy: string
  description: string
  /** A SecureString's KMS key. */
  keyId: string
  tier: string
  dataType: string
  allowedPattern: string
  /** The types of its policies (Expiration, ExpirationNotification, NoChangeNotification). */
  policies: string[]
  arn: string
}

/**
 * One parameter's current version. For a SecureString without decryption,
 * value is the ciphertext, which the UI never shows.
 */
export type ParameterDetails = {
  name: string
  type: ParameterType
  value: string
  version: number
  arn: string
  dataType: string
  modified: string
}

/** One version of a parameter, from its history. */
export type ParameterVersion = {
  version: number
  type: ParameterType
  value: string
  description: string
  modified: string
  modifiedBy: string
  labels: string[]
  /** A SecureString version's KMS key. */
  keyId: string
}

/**
 * A parameter as code reads it from a path (GetParametersByPath). A
 * SecureString read without decryption is hidden, with no value.
 */
export type ReadParameter = { name: string; type: ParameterType; value: string; hidden: boolean }

/** A tag of a parameter. */
export type ParameterTag = { key: string; value: string }

/** A parameter to create: what PutParameter takes, beyond tier, policies and data type. */
export type NewParameter = {
  name: string
  type: ParameterType
  value: string
  description?: string
  /** A SecureString's KMS key (an ID, ARN or alias); SSM's default key when left out. */
  keyId?: string
  allowedPattern?: string
  tags?: ParameterTag[]
}

/** A new version of a parameter: its value, and optionally a new type and description. */
export type NewVersion = {
  name: string
  type: ParameterType
  value: string
  description?: string
  keyId?: string
}

/** What a bulk delete did: the names deleted, and those SSM couldn't delete. */
export type DeleteOutcome = { deleted: string[]; invalid: string[] }

export const ssm = {
  /** Every parameter whose name begins with prefix ("" for all), sorted by name. */
  listParameters: async (instance: string, prefix: string): Promise<ParameterSummary[]> => {
    const parameters: ParameterSummary[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<SSM.DescribeParametersRequest, SSM.DescribeParametersResult>(
        instance,
        ssmService,
        "DescribeParameters",
        {
          MaxResults: 50,
          ...(prefix
            ? { ParameterFilters: [{ Key: "Name", Option: "BeginsWith", Values: [prefix] }] }
            : {}),
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const p of output.Parameters ?? []) {
        parameters.push(parameterSummary(p))
      }
      token = output.NextToken
    } while (token)
    return parameters.sort((a, b) => a.name.localeCompare(b.name))
  },

  /**
   * The current values of the named parameters, by name, 10 names a call and
   * never decrypted. SecureStrings are left out (see listedValues).
   */
  getValues: async (instance: string, names: string[]): Promise<Record<string, string>> => {
    const outputs = await Promise.all(
      batches(names).map((batch) =>
        sdkCall<SSM.GetParametersRequest, SSM.GetParametersResult>(
          instance,
          ssmService,
          "GetParameters",
          { Names: batch, WithDecryption: false },
        ),
      ),
    )
    return listedValues(outputs.flatMap((output) => output.Parameters ?? []))
  },

  /**
   * A parameter's current version, or one version by "name:3" or "name:label";
   * decrypt reads a SecureString's plain value.
   */
  getParameter: async (
    instance: string,
    name: string,
    decrypt: boolean,
  ): Promise<ParameterDetails> => {
    const output = await sdkCall<SSM.GetParameterRequest, SSM.GetParameterResult>(
      instance,
      ssmService,
      "GetParameter",
      { Name: name, WithDecryption: decrypt },
    )
    return parameterDetails(output.Parameter ?? {})
  },

  /** Every version of a parameter, newest first. SecureString values stay encrypted. */
  getHistory: async (instance: string, name: string): Promise<ParameterVersion[]> => {
    const versions: ParameterVersion[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<SSM.GetParameterHistoryRequest, SSM.GetParameterHistoryResult>(
        instance,
        ssmService,
        "GetParameterHistory",
        { Name: name, MaxResults: 50, ...(token ? { NextToken: token } : {}) },
      )
      for (const v of output.Parameters ?? []) {
        versions.push(parameterVersion(v))
      }
      token = output.NextToken
    } while (token)
    return versions.sort((a, b) => b.version - a.version)
  },

  /**
   * What code reading a path gets: every page of GetParametersByPath (at most
   * 10 a page), sorted by name. Decrypted values are only ever returned, never kept.
   */
  readPath: async (
    instance: string,
    path: string,
    recursive: boolean,
    decrypt: boolean,
  ): Promise<ReadParameter[]> => {
    const parameters: ReadParameter[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<SSM.GetParametersByPathRequest, SSM.GetParametersByPathResult>(
        instance,
        ssmService,
        "GetParametersByPath",
        {
          Path: path,
          Recursive: recursive,
          WithDecryption: decrypt,
          MaxResults: 10,
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const p of output.Parameters ?? []) {
        parameters.push(readParameter(p, decrypt))
      }
      token = output.NextToken
    } while (token)
    return parameters.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Creates a parameter; SSM refuses a name that already exists. */
  createParameter: (instance: string, parameter: NewParameter) =>
    sdkCall<SSM.PutParameterRequest, SSM.PutParameterResult>(instance, ssmService, "PutParameter", {
      Name: parameter.name,
      Type: parameter.type,
      Value: parameter.value,
      Overwrite: false,
      ...(parameter.description ? { Description: parameter.description } : {}),
      ...(parameter.keyId ? { KeyId: parameter.keyId } : {}),
      ...(parameter.allowedPattern ? { AllowedPattern: parameter.allowedPattern } : {}),
      ...(parameter.tags?.length
        ? { Tags: parameter.tags.map((t) => ({ Key: t.key, Value: t.value })) }
        : {}),
    }),

  /**
   * Writes a new version of an existing parameter (PutParameter with Overwrite),
   * which may change its type and description. SSM refuses tags here.
   */
  overwriteParameter: async (instance: string, change: NewVersion): Promise<number> => {
    const output = await sdkCall<SSM.PutParameterRequest, SSM.PutParameterResult>(
      instance,
      ssmService,
      "PutParameter",
      {
        Name: change.name,
        Type: change.type,
        Value: change.value,
        Overwrite: true,
        ...(change.description ? { Description: change.description } : {}),
        ...(change.keyId && change.type === "SecureString" ? { KeyId: change.keyId } : {}),
      },
    )
    return output.Version ?? 0
  },

  /**
   * Writes an older version's value, type, description and key as a new
   * version. A SecureString's value is decrypted for the write and returned nowhere.
   */
  restoreVersion: async (
    instance: string,
    name: string,
    version: ParameterVersion,
  ): Promise<number> => {
    const old = await ssm.getParameter(instance, `${name}:${version.version}`, true)
    return ssm.overwriteParameter(instance, {
      name,
      type: version.type,
      value: old.value,
      description: version.description || undefined,
      keyId: version.keyId || undefined,
    })
  },

  deleteParameter: (instance: string, name: string) =>
    sdkCall<SSM.DeleteParameterRequest, object>(instance, ssmService, "DeleteParameter", {
      Name: name,
    }),

  /** Deletes the named parameters, 10 names a call, one batch after another. */
  deleteParameters: async (instance: string, names: string[]): Promise<DeleteOutcome> => {
    const outcome: DeleteOutcome = { deleted: [], invalid: [] }
    for (const batch of batches(names)) {
      const output = await sdkCall<SSM.DeleteParametersRequest, SSM.DeleteParametersResult>(
        instance,
        ssmService,
        "DeleteParameters",
        { Names: batch },
      )
      outcome.deleted.push(...(output.DeletedParameters ?? []))
      outcome.invalid.push(...(output.InvalidParameters ?? []))
    }
    return outcome
  },

  /**
   * Puts labels on one version, moving each from any other version that had
   * it. Returns the labels SSM refused (InvalidLabels).
   */
  labelVersion: async (
    instance: string,
    name: string,
    version: number,
    labels: string[],
  ): Promise<string[]> => {
    const output = await sdkCall<SSM.LabelParameterVersionRequest, SSM.LabelParameterVersionResult>(
      instance,
      ssmService,
      "LabelParameterVersion",
      {
        Name: name,
        ParameterVersion: version,
        Labels: labels,
      },
    )
    return output.InvalidLabels ?? []
  },

  /** Takes labels off one version. */
  unlabelVersion: (instance: string, name: string, version: number, labels: string[]) =>
    sdkCall<SSM.UnlabelParameterVersionRequest, SSM.UnlabelParameterVersionResult>(
      instance,
      ssmService,
      "UnlabelParameterVersion",
      { Name: name, ParameterVersion: version, Labels: labels },
    ),

  /** A parameter's tags, by key. */
  listTags: async (instance: string, name: string): Promise<ParameterTag[]> => {
    const output = await sdkCall<SSM.ListTagsForResourceRequest, SSM.ListTagsForResourceResult>(
      instance,
      ssmService,
      "ListTagsForResource",
      { ResourceType: "Parameter", ResourceId: name },
    )
    return parameterTags(output.TagList ?? [])
  },

  /** Saves edited tags: removes the dropped keys, then adds the new and changed tags. */
  saveTags: async (
    instance: string,
    name: string,
    saved: ParameterTag[],
    edited: ParameterTag[],
  ): Promise<void> => {
    const { add, remove } = tagChanges(saved, edited)
    if (remove.length > 0) {
      await sdkCall<SSM.RemoveTagsFromResourceRequest, object>(
        instance,
        ssmService,
        "RemoveTagsFromResource",
        { ResourceType: "Parameter", ResourceId: name, TagKeys: remove },
      )
    }
    if (add.length > 0) {
      await sdkCall<SSM.AddTagsToResourceRequest, object>(
        instance,
        ssmService,
        "AddTagsToResource",
        {
          ResourceType: "Parameter",
          ResourceId: name,
          Tags: add.map((t) => ({ Key: t.key, Value: t.value })),
        },
      )
    }
  },
}
