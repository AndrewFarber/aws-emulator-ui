// SSM: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import type { SSM } from "../sdk"
import { parameterDetails, parameterSummary, parameterVersion } from "./map"

/** The three types of an SSM parameter. */
export const parameterTypes = ["String", "StringList", "SecureString"] as const

export type ParameterType = (typeof parameterTypes)[number]

/** A parameter as the list shows it, from DescribeParameters (which never returns values). */
export type ParameterSummary = {
  name: string
  type: ParameterType
  version: number
  modified: string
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
}

export const ssm = {
  /** Every parameter whose name begins with prefix ("" for all), sorted by name. */
  listParameters: async (instance: string, prefix: string): Promise<ParameterSummary[]> => {
    const parameters: ParameterSummary[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<SSM.DescribeParametersRequest, SSM.DescribeParametersResult>(
        instance,
        "ssm",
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

  /** A parameter's current version; decrypt reads a SecureString's plain value. */
  getParameter: async (
    instance: string,
    name: string,
    decrypt: boolean,
  ): Promise<ParameterDetails> => {
    const output = await sdkCall<SSM.GetParameterRequest, SSM.GetParameterResult>(
      instance,
      "ssm",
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
        "ssm",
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

  /** Creates a parameter; SSM refuses a name that already exists. */
  createParameter: (
    instance: string,
    parameter: { name: string; type: ParameterType; value: string; description?: string },
  ) =>
    sdkCall<SSM.PutParameterRequest, SSM.PutParameterResult>(instance, "ssm", "PutParameter", {
      Name: parameter.name,
      Type: parameter.type,
      Value: parameter.value,
      Overwrite: false,
      ...(parameter.description ? { Description: parameter.description } : {}),
    }),

  /** Writes a new version of an existing parameter, keeping its type. */
  putValue: async (
    instance: string,
    name: string,
    type: ParameterType,
    value: string,
  ): Promise<{ Version: number }> => {
    const output = await sdkCall<SSM.PutParameterRequest, SSM.PutParameterResult>(
      instance,
      "ssm",
      "PutParameter",
      { Name: name, Type: type, Value: value, Overwrite: true },
    )
    return { Version: output.Version ?? 0 }
  },

  deleteParameter: (instance: string, name: string) =>
    sdkCall<SSM.DeleteParameterRequest, object>(instance, "ssm", "DeleteParameter", {
      Name: name,
    }),
}
