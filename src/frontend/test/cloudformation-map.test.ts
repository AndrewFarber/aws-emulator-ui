// CloudFormation's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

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
} from "../src/api/cloudformation/map.ts"
import type { CloudFormation, Jsonified } from "../src/api/sdk.ts"

const stackId =
  "arn:aws:cloudformation:us-east-1:000000000000:stack/site/5e4f2a70-dc1b-11ee-b3a1-0affd3c6f1a1"

test("a stack summary keeps its times as ISO strings", () => {
  const summary: Jsonified<CloudFormation.StackSummary> = {
    StackId: stackId,
    StackName: "site",
    TemplateDescription: "The site",
    CreationTime: "2026-12-17T09:00:00.000Z",
    LastUpdatedTime: "2026-12-17T10:00:00.000Z",
    StackStatus: "UPDATE_COMPLETE",
  }
  assert.deepEqual(toStackSummary(summary), {
    name: "site",
    id: stackId,
    status: "UPDATE_COMPLETE",
    statusReason: undefined,
    description: "The site",
    created: "2026-12-17T09:00:00.000Z",
    updated: "2026-12-17T10:00:00.000Z",
    deleted: undefined,
  })
})

test("a stack's details have its outputs, parameters and drift status", () => {
  const stack: Jsonified<CloudFormation.Stack> = {
    StackId: stackId,
    StackName: "site",
    Description: "The site",
    CreationTime: "2026-12-17T09:00:00.000Z",
    StackStatus: "CREATE_COMPLETE",
    Capabilities: ["CAPABILITY_IAM"],
    DriftInformation: { StackDriftStatus: "IN_SYNC" },
    Outputs: [
      {
        OutputKey: "BucketName",
        OutputValue: "site-bucket",
        Description: "Where the site lives",
        ExportName: "site-bucket-name",
      },
      { OutputKey: "Url" },
    ],
    Parameters: [{ ParameterKey: "Stage", ParameterValue: "dev" }],
  }
  assert.deepEqual(toStackDetails(stack), {
    name: "site",
    id: stackId,
    status: "CREATE_COMPLETE",
    statusReason: undefined,
    description: "The site",
    created: "2026-12-17T09:00:00.000Z",
    updated: undefined,
    deleted: undefined,
    capabilities: ["CAPABILITY_IAM"],
    driftStatus: "IN_SYNC",
    outputs: [
      {
        key: "BucketName",
        value: "site-bucket",
        description: "Where the site lives",
        exportName: "site-bucket-name",
      },
      { key: "Url", value: "", description: undefined, exportName: undefined },
    ],
    parameters: [{ key: "Stage", value: "dev" }],
  })
})

test("a stack missing its optional members was never checked for drift", () => {
  const details = toStackDetails({
    StackName: "bare",
    CreationTime: undefined,
    StackStatus: undefined,
  })
  assert.equal(details.driftStatus, "NOT_CHECKED")
  assert.equal(details.created, "")
  assert.deepEqual(details.outputs, [])
  assert.deepEqual(details.parameters, [])
  assert.deepEqual(details.capabilities, [])
})

test("a change set keeps its statuses", () => {
  const summary: Jsonified<CloudFormation.ChangeSetSummary> = {
    StackId: stackId,
    StackName: "site",
    ChangeSetId: "arn:aws:cloudformation:us-east-1:000000000000:changeSet/next/1a2b",
    ChangeSetName: "next",
    ExecutionStatus: "AVAILABLE",
    Status: "CREATE_COMPLETE",
    CreationTime: "2026-12-17T11:00:00.000Z",
  }
  assert.deepEqual(toChangeSet(summary), {
    name: "next",
    id: "arn:aws:cloudformation:us-east-1:000000000000:changeSet/next/1a2b",
    status: "CREATE_COMPLETE",
    executionStatus: "AVAILABLE",
    statusReason: undefined,
    created: "2026-12-17T11:00:00.000Z",
  })
})

test("a template's validation lists its parameters, NoEcho false when missing", () => {
  const output: Jsonified<CloudFormation.ValidateTemplateOutput> = {
    Description: "The site",
    Capabilities: ["CAPABILITY_NAMED_IAM"],
    CapabilitiesReason: "The following resource(s) require capabilities: [AWS::IAM::Role]",
    Parameters: [
      { ParameterKey: "Stage", DefaultValue: "dev", Description: "Which stage", NoEcho: false },
      { ParameterKey: "Password", NoEcho: true },
      { ParameterKey: "Plain" },
    ],
  }
  assert.deepEqual(toValidation(output), {
    description: "The site",
    capabilities: ["CAPABILITY_NAMED_IAM"],
    capabilitiesReason: "The following resource(s) require capabilities: [AWS::IAM::Role]",
    parameters: [
      { key: "Stage", defaultValue: "dev", description: "Which stage", noEcho: false },
      { key: "Password", defaultValue: undefined, description: undefined, noEcho: true },
      { key: "Plain", defaultValue: undefined, description: undefined, noEcho: false },
    ],
  })
  assert.deepEqual(toValidation({}), {
    description: undefined,
    capabilities: [],
    capabilitiesReason: undefined,
    parameters: [],
  })
})

test("a stack event and a stack resource keep their IDs, type and status", () => {
  const event: Jsonified<CloudFormation.StackEvent> = {
    StackId: stackId,
    EventId: "Bucket-CREATE_FAILED-2026-12-17T09:01:00.000Z",
    StackName: "site",
    LogicalResourceId: "Bucket",
    PhysicalResourceId: "",
    ResourceType: "AWS::S3::Bucket",
    Timestamp: "2026-12-17T09:01:00.000Z",
    ResourceStatus: "CREATE_FAILED",
    ResourceStatusReason: "Bucket already exists",
  }
  assert.deepEqual(toStackEvent(event), {
    id: "Bucket-CREATE_FAILED-2026-12-17T09:01:00.000Z",
    time: "2026-12-17T09:01:00.000Z",
    logicalId: "Bucket",
    physicalId: "",
    type: "AWS::S3::Bucket",
    status: "CREATE_FAILED",
    reason: "Bucket already exists",
  })
  const resource: Jsonified<CloudFormation.StackResourceSummary> = {
    LogicalResourceId: "Queue",
    PhysicalResourceId: "http://127.0.0.1:4566/000000000000/site-Queue",
    ResourceType: "AWS::SQS::Queue",
    LastUpdatedTimestamp: "2026-12-17T09:02:00.000Z",
    ResourceStatus: "CREATE_COMPLETE",
  }
  assert.deepEqual(toStackResource(resource), {
    logicalId: "Queue",
    physicalId: "http://127.0.0.1:4566/000000000000/site-Queue",
    type: "AWS::SQS::Queue",
    status: "CREATE_COMPLETE",
    reason: undefined,
    updated: "2026-12-17T09:02:00.000Z",
  })
})

test("a change names what changes; an empty physical ID or replacement is left out", () => {
  const change: Jsonified<CloudFormation.Change> = {
    Type: "Resource",
    ResourceChange: {
      Action: "Modify",
      LogicalResourceId: "Queue",
      PhysicalResourceId: "",
      ResourceType: "AWS::SQS::Queue",
      Replacement: "" as CloudFormation.Replacement,
      Details: [
        { Target: { Attribute: "Properties", Name: "VisibilityTimeout" } },
        { Target: { Attribute: "Tags" } },
      ],
    },
  }
  assert.deepEqual(toStackChange(change), {
    action: "Modify",
    logicalId: "Queue",
    physicalId: undefined,
    type: "AWS::SQS::Queue",
    replacement: undefined,
    details: ["Properties VisibilityTimeout", "Tags"],
  })
})

test("a change without a resource change is skipped", () => {
  assert.equal(toStackChange({ Type: "Resource" }), undefined)
})

test("a drift detection's status, with zero drifted resources when missing", () => {
  const output: Jsonified<CloudFormation.DescribeStackDriftDetectionStatusOutput> = {
    StackId: stackId,
    StackDriftDetectionId: "b78ac9b0-dec1-11e7-a451-50a68a3e4be2",
    StackDriftStatus: "DRIFTED",
    DetectionStatus: "DETECTION_COMPLETE",
    DriftedStackResourceCount: 1,
    Timestamp: "2026-12-17T12:00:00.000Z",
  }
  assert.deepEqual(toDriftDetection(output), {
    status: "DETECTION_COMPLETE",
    reason: undefined,
    stackDriftStatus: "DRIFTED",
    driftedResources: 1,
  })
  const started = toDriftDetection({
    StackId: stackId,
    StackDriftDetectionId: "b78ac9b0",
    DetectionStatus: "DETECTION_IN_PROGRESS",
    Timestamp: "2026-12-17T12:00:00.000Z",
  })
  assert.equal(started.driftedResources, 0)
  assert.equal(started.stackDriftStatus, undefined)
})

test("a resource's drift lists its property differences", () => {
  const drift: Jsonified<CloudFormation.StackResourceDrift> = {
    StackId: stackId,
    LogicalResourceId: "Queue",
    PhysicalResourceId: "site-Queue",
    ResourceType: "AWS::SQS::Queue",
    StackResourceDriftStatus: "MODIFIED",
    Timestamp: "2026-12-17T12:00:00.000Z",
    PropertyDifferences: [
      {
        PropertyPath: "/VisibilityTimeout",
        ExpectedValue: "30",
        ActualValue: "60",
        DifferenceType: "NOT_EQUAL",
      },
    ],
  }
  assert.deepEqual(toResourceDrift(drift), {
    logicalId: "Queue",
    physicalId: "site-Queue",
    type: "AWS::SQS::Queue",
    status: "MODIFIED",
    differences: [{ path: "/VisibilityTimeout", expected: "30", actual: "60", type: "NOT_EQUAL" }],
  })
})
