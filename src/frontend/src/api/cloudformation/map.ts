// CloudFormation: its outputs, as they cross in a call, in the shapes its console
// works with. Plain functions, no React, so `just test-frontend` tests them under plain Node.

import type { CloudFormation, Jsonified } from "../sdk"
import type {
  CfnValidation,
  StackChange,
  StackChangeSet,
  StackDetails,
  StackDriftDetection,
  StackEvent,
  StackResource,
  StackResourceDrift,
  StackSummary,
} from "./client"

// The parts of CloudFormation's outputs the UI reads, as they cross in a call.
type CfnStackSummary = Jsonified<CloudFormation.StackSummary>
type CfnStack = Jsonified<CloudFormation.Stack>
type CfnChangeSetSummary =
  | Jsonified<CloudFormation.ChangeSetSummary>
  | Jsonified<CloudFormation.DescribeChangeSetOutput>

/** One stack of ListStacks. */
export function toStackSummary(s: CfnStackSummary): StackSummary {
  return {
    name: s.StackName ?? "",
    id: s.StackId ?? "",
    status: s.StackStatus ?? "",
    statusReason: s.StackStatusReason ?? undefined,
    description: s.TemplateDescription ?? undefined,
    created: s.CreationTime ?? "",
    updated: s.LastUpdatedTime ?? undefined,
    deleted: s.DeletionTime ?? undefined,
  }
}

/** One stack of DescribeStacks, with its outputs and parameters. */
export function toStackDetails(s: CfnStack): StackDetails {
  return {
    name: s.StackName ?? "",
    id: s.StackId ?? "",
    status: s.StackStatus ?? "",
    statusReason: s.StackStatusReason ?? undefined,
    description: s.Description ?? undefined,
    created: s.CreationTime ?? "",
    updated: s.LastUpdatedTime ?? undefined,
    deleted: s.DeletionTime ?? undefined,
    capabilities: s.Capabilities ?? [],
    driftStatus: s.DriftInformation?.StackDriftStatus ?? "NOT_CHECKED",
    outputs: (s.Outputs ?? []).map((o) => ({
      key: o.OutputKey ?? "",
      value: o.OutputValue ?? "",
      description: o.Description ?? undefined,
      exportName: o.ExportName ?? undefined,
    })),
    parameters: (s.Parameters ?? []).map((p) => ({
      key: p.ParameterKey ?? "",
      value: p.ParameterValue ?? "",
    })),
  }
}

/** A change set from ListChangeSets, or the first page of DescribeChangeSet. */
export function toChangeSet(c: CfnChangeSetSummary): StackChangeSet {
  return {
    name: c.ChangeSetName ?? "",
    id: c.ChangeSetId ?? "",
    status: c.Status ?? "",
    executionStatus: c.ExecutionStatus ?? "",
    statusReason: c.StatusReason ?? undefined,
    created: c.CreationTime ?? "",
  }
}

/** What ValidateTemplate says about a template. */
export function toValidation(
  output: Jsonified<CloudFormation.ValidateTemplateOutput>,
): CfnValidation {
  return {
    description: output.Description ?? undefined,
    capabilities: output.Capabilities ?? [],
    capabilitiesReason: output.CapabilitiesReason ?? undefined,
    parameters: (output.Parameters ?? []).map((p) => ({
      key: p.ParameterKey ?? "",
      defaultValue: p.DefaultValue ?? undefined,
      description: p.Description ?? undefined,
      noEcho: p.NoEcho ?? false,
    })),
  }
}

/** One event of DescribeStackEvents. */
export function toStackEvent(e: Jsonified<CloudFormation.StackEvent>): StackEvent {
  return {
    id: e.EventId ?? "",
    time: e.Timestamp ?? "",
    logicalId: e.LogicalResourceId ?? "",
    physicalId: e.PhysicalResourceId ?? "",
    type: e.ResourceType ?? "",
    status: e.ResourceStatus ?? "",
    reason: e.ResourceStatusReason ?? undefined,
    ...(e.ClientRequestToken ? { operation: e.ClientRequestToken } : {}),
  }
}

/** One resource of ListStackResources. */
export function toStackResource(r: Jsonified<CloudFormation.StackResourceSummary>): StackResource {
  return {
    logicalId: r.LogicalResourceId ?? "",
    physicalId: r.PhysicalResourceId ?? "",
    type: r.ResourceType ?? "",
    status: r.ResourceStatus ?? "",
    reason: r.ResourceStatusReason ?? undefined,
    updated: r.LastUpdatedTimestamp ?? "",
  }
}

/** One change of DescribeChangeSet, or undefined when it changes no resource. */
export function toStackChange(c: Jsonified<CloudFormation.Change>): StackChange | undefined {
  const r = c.ResourceChange
  if (!r) return undefined
  return {
    action: r.Action ?? "",
    logicalId: r.LogicalResourceId ?? "",
    physicalId: r.PhysicalResourceId || undefined,
    type: r.ResourceType ?? "",
    replacement: r.Replacement || undefined,
    details: (r.Details ?? []).map((d) =>
      [d.Target?.Attribute, d.Target?.Name].filter((part) => part).join(" "),
    ),
  }
}

/** How a drift detection is going, from DescribeStackDriftDetectionStatus. */
export function toDriftDetection(
  output: Jsonified<CloudFormation.DescribeStackDriftDetectionStatusOutput>,
): StackDriftDetection {
  return {
    status: output.DetectionStatus ?? "",
    reason: output.DetectionStatusReason ?? undefined,
    stackDriftStatus: output.StackDriftStatus ?? undefined,
    driftedResources: output.DriftedStackResourceCount ?? 0,
  }
}

/** What a drift detection found for one resource, from DescribeStackResourceDrifts. */
export function toResourceDrift(
  d: Jsonified<CloudFormation.StackResourceDrift>,
): StackResourceDrift {
  return {
    logicalId: d.LogicalResourceId ?? "",
    physicalId: d.PhysicalResourceId ?? "",
    type: d.ResourceType ?? "",
    status: d.StackResourceDriftStatus ?? "",
    differences: (d.PropertyDifferences ?? []).map((p) => ({
      path: p.PropertyPath ?? "",
      expected: p.ExpectedValue ?? "",
      actual: p.ActualValue ?? "",
      type: p.DifferenceType ?? "",
    })),
  }
}
