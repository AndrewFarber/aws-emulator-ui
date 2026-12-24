// CloudFormation: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { RegionParams } from "@/api/types"
import { invoke, sdkCall } from "../client"
import type { CloudFormation, Jsonified } from "../sdk"
import {
  toChangeSet,
  toDriftDetection,
  toResourceDrift,
  toStackChange,
  toStackDetails,
  toStackEvent,
  toStackResource,
  toStackSummary,
  toValidation,
} from "./map"

/** AWS CloudFormation's service ID. */
const cfnService = "cloudformation"

/** A stack, as the stack list shows it. */
export type StackSummary = {
  name: string
  /** The stack's ARN; the only way to address a deleted stack. */
  id: string
  status: string
  statusReason?: string
  description?: string
  created: string
  updated?: string
  deleted?: string
}

/** One output a stack publishes. */
export type StackOutput = {
  key: string
  value: string
  description?: string
  exportName?: string
}

/** One parameter value a stack was given. */
export type StackParameter = { key: string; value: string }

/** A stack with its outputs, parameters and capabilities. */
export type StackDetails = StackSummary & {
  outputs: StackOutput[]
  parameters: StackParameter[]
  capabilities: string[]
  /** IN_SYNC, DRIFTED or NOT_CHECKED, from the last drift detection. */
  driftStatus: string
}

/** One event in a stack's history: a status change of the stack or one of its resources. */
export type StackEvent = {
  id: string
  time: string
  logicalId: string
  physicalId: string
  type: string
  status: string
  reason?: string
  /** The operation it belongs to: the client request token every event of one call shares. */
  operation?: string
}

/** One resource a stack manages. */
export type StackResource = {
  logicalId: string
  physicalId: string
  type: string
  status: string
  reason?: string
  updated: string
}

/** A stack's template: what was sent, and CloudFormation's processed form when it has one. */
export type StackTemplate = { original: string; processed?: string }

/** One parameter a template declares, as ValidateTemplate reports it. */
export type CfnTemplateParameter = {
  key: string
  defaultValue?: string
  description?: string
  noEcho: boolean
}

/** What ValidateTemplate says about a template. */
export type CfnValidation = {
  description?: string
  parameters: CfnTemplateParameter[]
  /** The capabilities CreateStack needs to be given for this template. */
  capabilities: string[]
  capabilitiesReason?: string
}

/** The capabilities a template can need, so CreateStack can be told it may use them. */
export const stackCapabilities = [
  "CAPABILITY_IAM",
  "CAPABILITY_NAMED_IAM",
  "CAPABILITY_AUTO_EXPAND",
] as const

/** A stack to create. */
export type StackNew = {
  name: string
  templateBody: string
  parameters: StackParameter[]
  capabilities: string[]
}

/** A new template for an existing stack, as a change set to review first. */
export type StackChangeSetNew = {
  stack: string
  changeSetName: string
  templateBody: string
  /** A value for every parameter the new template declares. */
  parameters: StackParameter[]
  capabilities: string[]
}

/** A change set, as the list shows it. */
export type StackChangeSet = {
  name: string
  id: string
  /** CREATE_PENDING, CREATE_IN_PROGRESS, CREATE_COMPLETE or FAILED. */
  status: string
  /** AVAILABLE when it can be executed. */
  executionStatus: string
  statusReason?: string
  created: string
}

/** One resource a change set would change. */
export type StackChange = {
  /** Add, Modify, Remove, Import or Dynamic. */
  action: string
  logicalId: string
  physicalId?: string
  type: string
  /** True, False or Conditional; only for Modify. */
  replacement?: string
  /** The properties or attributes that change. */
  details: string[]
}

/** A change set with the changes it would make. */
export type StackChangeSetDetails = StackChangeSet & { changes: StackChange[] }

/** One property that differs between the template and the resource. */
export type StackPropertyDifference = {
  path: string
  expected: string
  actual: string
  /** ADD, REMOVE or NOT_EQUAL. */
  type: string
}

/** What a drift detection found for one resource. */
export type StackResourceDrift = {
  logicalId: string
  physicalId: string
  type: string
  /** IN_SYNC, MODIFIED, DELETED or NOT_CHECKED. */
  status: string
  differences: StackPropertyDifference[]
}

/** How a drift detection is going, and what it found. */
export type StackDriftDetection = {
  /** DETECTION_IN_PROGRESS, DETECTION_COMPLETE or DETECTION_FAILED. */
  status: string
  reason?: string
  /** DRIFTED, IN_SYNC, UNKNOWN or NOT_CHECKED. */
  stackDriftStatus?: string
  driftedResources: number
}

/** The release's coverage of one resource type: created or not (docs/ontology.md, rule 3). */
export type StackResourceTypeCoverage = import("../types").ResourceTypeCoverage

/** CloudFormation's Parameters input. */
function parametersInput(parameters: StackParameter[]): CloudFormation.Parameter[] {
  return parameters.map((p) => ({ ParameterKey: p.key, ParameterValue: p.value }))
}

export const cloudFormation = {
  /** Every stack, deleted ones included (CloudFormation keeps them for 90 days), newest first. */
  listStacks: async (where: RegionParams): Promise<StackSummary[]> => {
    const stacks: StackSummary[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<CloudFormation.ListStacksInput, CloudFormation.ListStacksOutput>(
        where,
        cfnService,
        "ListStacks",
        { ...(token ? { NextToken: token } : {}) },
      )
      stacks.push(...(output.StackSummaries ?? []).map(toStackSummary))
      token = output.NextToken ?? undefined
    } while (token)
    return stacks.sort((a, b) => b.created.localeCompare(a.created))
  },

  /** One stack, by name, or by ID for a deleted one. */
  describeStack: async (where: RegionParams, stack: string): Promise<StackDetails> => {
    const output = await sdkCall<
      CloudFormation.DescribeStacksInput,
      CloudFormation.DescribeStacksOutput
    >(where, cfnService, "DescribeStacks", { StackName: stack })
    const found = output.Stacks?.[0]
    if (!found) {
      throw new Error(`Stack ${stack} does not exist`)
    }
    return toStackDetails(found)
  },

  /** What CloudFormation makes of a template: its parameters and the capabilities it needs. */
  validateTemplate: async (where: RegionParams, templateBody: string): Promise<CfnValidation> => {
    const output = await sdkCall<
      CloudFormation.ValidateTemplateInput,
      CloudFormation.ValidateTemplateOutput
    >(where, cfnService, "ValidateTemplate", { TemplateBody: templateBody })
    return toValidation(output)
  },

  /** Starts creating a stack; it settles later (watch its status and events). */
  createStack: (where: RegionParams, stack: StackNew) =>
    sdkCall<CloudFormation.CreateStackInput, CloudFormation.CreateStackOutput>(
      where,
      cfnService,
      "CreateStack",
      {
        StackName: stack.name,
        TemplateBody: stack.templateBody,
        Parameters: parametersInput(stack.parameters),
        Capabilities: stack.capabilities as CloudFormation.Capability[],
      },
    ),

  /**
   * Starts deleting a stack. Retained resources are only for a stack whose
   * delete failed: CloudFormation leaves them in place and deletes the rest.
   */
  deleteStack: (where: RegionParams, stack: string, retainResources: string[] = []) =>
    sdkCall<CloudFormation.DeleteStackInput, object>(where, cfnService, "DeleteStack", {
      StackName: stack,
      ...(retainResources.length > 0 ? { RetainResources: retainResources } : {}),
    }),

  /** Every event of a stack, newest first. */
  listEvents: async (where: RegionParams, stack: string): Promise<StackEvent[]> => {
    const events: StackEvent[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        CloudFormation.DescribeStackEventsInput,
        CloudFormation.DescribeStackEventsOutput
      >(where, cfnService, "DescribeStackEvents", {
        StackName: stack,
        ...(token ? { NextToken: token } : {}),
      })
      events.push(...(output.StackEvents ?? []).map(toStackEvent))
      token = output.NextToken ?? undefined
    } while (token)
    return events.sort((a, b) => b.time.localeCompare(a.time))
  },

  /** Every resource a stack manages. */
  listResources: async (where: RegionParams, stack: string): Promise<StackResource[]> => {
    const resources: StackResource[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        CloudFormation.ListStackResourcesInput,
        CloudFormation.ListStackResourcesOutput
      >(where, cfnService, "ListStackResources", {
        StackName: stack,
        ...(token ? { NextToken: token } : {}),
      })
      resources.push(...(output.StackResourceSummaries ?? []).map(toStackResource))
      token = output.NextToken ?? undefined
    } while (token)
    return resources.sort((a, b) => a.logicalId.localeCompare(b.logicalId))
  },

  /** A stack's template as sent, and as CloudFormation processed it when that stage exists. */
  getTemplate: async (where: RegionParams, stack: string): Promise<StackTemplate> => {
    const original = await sdkCall<
      CloudFormation.GetTemplateInput,
      CloudFormation.GetTemplateOutput
    >(where, cfnService, "GetTemplate", { StackName: stack, TemplateStage: "Original" })
    const stages = original.StagesAvailable ?? []
    if (!stages.includes("Processed")) {
      return { original: original.TemplateBody ?? "" }
    }
    const processed = await sdkCall<
      CloudFormation.GetTemplateInput,
      CloudFormation.GetTemplateOutput
    >(where, cfnService, "GetTemplate", { StackName: stack, TemplateStage: "Processed" })
    return { original: original.TemplateBody ?? "", processed: processed.TemplateBody ?? "" }
  },

  /** Every change set of a stack, newest first. */
  listChangeSets: async (where: RegionParams, stack: string): Promise<StackChangeSet[]> => {
    const changeSets: StackChangeSet[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        CloudFormation.ListChangeSetsInput,
        CloudFormation.ListChangeSetsOutput
      >(where, cfnService, "ListChangeSets", {
        StackName: stack,
        ...(token ? { NextToken: token } : {}),
      })
      changeSets.push(...(output.Summaries ?? []).map(toChangeSet))
      token = output.NextToken ?? undefined
    } while (token)
    return changeSets.sort((a, b) => b.created.localeCompare(a.created))
  },

  /** Creates a change set that would update a stack to a new template. */
  createChangeSet: (where: RegionParams, changeSet: StackChangeSetNew) =>
    sdkCall<CloudFormation.CreateChangeSetInput, CloudFormation.CreateChangeSetOutput>(
      where,
      cfnService,
      "CreateChangeSet",
      {
        StackName: changeSet.stack,
        ChangeSetName: changeSet.changeSetName,
        ChangeSetType: "UPDATE",
        TemplateBody: changeSet.templateBody,
        Parameters: parametersInput(changeSet.parameters),
        Capabilities: changeSet.capabilities as CloudFormation.Capability[],
      },
    ),

  /** One change set, with every change it would make. */
  describeChangeSet: async (
    where: RegionParams,
    stack: string,
    changeSet: string,
  ): Promise<StackChangeSetDetails> => {
    const changes: StackChange[] = []
    let first: Jsonified<CloudFormation.DescribeChangeSetOutput> | undefined
    let token: string | undefined
    do {
      const output = await sdkCall<
        CloudFormation.DescribeChangeSetInput,
        CloudFormation.DescribeChangeSetOutput
      >(where, cfnService, "DescribeChangeSet", {
        StackName: stack,
        ChangeSetName: changeSet,
        ...(token ? { NextToken: token } : {}),
      })
      first ??= output
      for (const c of output.Changes ?? []) {
        const change = toStackChange(c)
        if (change) changes.push(change)
      }
      token = output.NextToken ?? undefined
    } while (token)
    if (!first) {
      throw new Error(`Change set ${changeSet} has no description`)
    }
    return { ...toChangeSet(first), changes }
  },

  /** Applies a change set to its stack, which then updates. */
  executeChangeSet: (where: RegionParams, stack: string, changeSet: string) =>
    sdkCall<CloudFormation.ExecuteChangeSetInput, CloudFormation.ExecuteChangeSetOutput>(
      where,
      cfnService,
      "ExecuteChangeSet",
      { StackName: stack, ChangeSetName: changeSet },
    ),

  /** Discards a change set without applying it. */
  deleteChangeSet: (where: RegionParams, stack: string, changeSet: string) =>
    sdkCall<CloudFormation.DeleteChangeSetInput, CloudFormation.DeleteChangeSetOutput>(
      where,
      cfnService,
      "DeleteChangeSet",
      { StackName: stack, ChangeSetName: changeSet },
    ),

  /** Starts a drift detection and returns its ID. */
  detectDrift: async (where: RegionParams, stack: string): Promise<string> => {
    const output = await sdkCall<
      CloudFormation.DetectStackDriftInput,
      CloudFormation.DetectStackDriftOutput
    >(where, cfnService, "DetectStackDrift", { StackName: stack })
    if (!output.StackDriftDetectionId) {
      throw new Error(`CloudFormation returned no drift detection ID for ${stack}`)
    }
    return output.StackDriftDetectionId
  },

  /** How a drift detection is going. */
  driftDetection: async (
    where: RegionParams,
    detectionId: string,
  ): Promise<StackDriftDetection> => {
    const output = await sdkCall<
      CloudFormation.DescribeStackDriftDetectionStatusInput,
      CloudFormation.DescribeStackDriftDetectionStatusOutput
    >(where, cfnService, "DescribeStackDriftDetectionStatus", {
      StackDriftDetectionId: detectionId,
    })
    return toDriftDetection(output)
  },

  /** What the last drift detection found for each resource it checked. */
  resourceDrifts: async (where: RegionParams, stack: string): Promise<StackResourceDrift[]> => {
    const drifts: StackResourceDrift[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        CloudFormation.DescribeStackResourceDriftsInput,
        CloudFormation.DescribeStackResourceDriftsOutput
      >(where, cfnService, "DescribeStackResourceDrifts", {
        StackName: stack,
        ...(token ? { NextToken: token } : {}),
      })
      drifts.push(...(output.StackResourceDrifts ?? []).map(toResourceDrift))
      token = output.NextToken ?? undefined
    } while (token)
    return drifts.sort((a, b) => a.logicalId.localeCompare(b.logicalId))
  },

  /**
   * The release's coverage of each resource type it lists, or null when its
   * catalog doesn't cover resource types (or there is no catalog).
   */
  resourceTypeCoverage: async (instance: string): Promise<StackResourceTypeCoverage[] | null> => {
    const listed = await invoke("resourceTypes.list", { instance })
    const resourceTypes = listed.resourceTypes ?? []
    return resourceTypes.length > 0 ? resourceTypes : null
  },
}
