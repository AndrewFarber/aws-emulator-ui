// Every wire protocol the engine speaks, against the real aws-emulator: one
// round trip each through the client built from the service's model. The
// SDK's schema format is internal to it, so an SDK update that changes it
// fails here, protocol by protocol.

import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { clientFor, type ServiceClient } from "../src/calls/clients.ts"
import { SdkService } from "../src/calls/sdk-service.ts"
import {
  type RealEmulator,
  skipWithoutEmulator,
  startRealEmulator,
} from "./fixtures/real-emulator.ts"

/** One protocol's round trip: something written, then read back. */
interface RoundTrip {
  protocol: string
  service: string
  run(client: ServiceClient): Promise<void>
}

const roundTrips: RoundTrip[] = [
  {
    protocol: "aws.protocols#awsJson1_0",
    service: "sqs",
    async run(client) {
      await client.send("CreateQueue", {
        QueueName: "protocols",
        Attributes: { DelaySeconds: "3" },
      })
      const { QueueUrl } = await client.send("GetQueueUrl", { QueueName: "protocols" })
      const { Attributes } = await client.send("GetQueueAttributes", {
        QueueUrl,
        AttributeNames: ["DelaySeconds"],
      })
      assert.deepEqual(Attributes, { DelaySeconds: "3" })
    },
  },
  {
    protocol: "aws.protocols#awsJson1_1",
    service: "cloudwatchlogs",
    async run(client) {
      await client.send("CreateLogGroup", { logGroupName: "/protocols/json11" })
      const { logGroups } = await client.send("DescribeLogGroups", {
        logGroupNamePrefix: "/protocols/",
      })
      const [group] = logGroups as { logGroupName: string; creationTime: number }[]
      assert.equal(group.logGroupName, "/protocols/json11")
      assert.equal(typeof group.creationTime, "number")
    },
  },
  {
    protocol: "aws.protocols#restJson1",
    service: "apigatewayv2",
    async run(client) {
      const { ApiId } = await client.send("CreateApi", {
        Name: "protocols",
        ProtocolType: "HTTP",
        Tags: { team: "emulator-ui" },
      })
      // ApiId travels in the path; CreatedDate comes back as a timestamp.
      const api = await client.send("GetApi", { ApiId })
      assert.equal(api.Name, "protocols")
      assert.deepEqual(api.Tags, { team: "emulator-ui" })
      assert.ok(api.CreatedDate instanceof Date, String(api.CreatedDate))
    },
  },
  {
    protocol: "aws.protocols#restXml",
    service: "s3",
    async run(client) {
      await client.send("CreateBucket", { Bucket: "protocols" })
      await client.send("PutBucketTagging", {
        Bucket: "protocols",
        Tagging: { TagSet: [{ Key: "team", Value: "emulator-ui" }] },
      })
      const { TagSet } = await client.send("GetBucketTagging", { Bucket: "protocols" })
      assert.deepEqual(TagSet, [{ Key: "team", Value: "emulator-ui" }])
    },
  },
  {
    protocol: "aws.protocols#awsQuery",
    service: "iam",
    async run(client) {
      await client.send("CreateRole", {
        RoleName: "protocols",
        AssumeRolePolicyDocument: JSON.stringify({ Version: "2012-10-17", Statement: [] }),
        Tags: [{ Key: "team", Value: "emulator-ui" }],
      })
      const { Role } = await client.send("GetRole", { RoleName: "protocols" })
      const role = Role as { RoleName: string; CreateDate: unknown }
      assert.equal(role.RoleName, "protocols")
      assert.ok(role.CreateDate instanceof Date, String(role.CreateDate))
    },
  },
  {
    protocol: "aws.protocols#ec2Query",
    service: "ec2",
    async run(client) {
      await client.send("CreateVpc", {
        CidrBlock: "10.42.0.0/16",
        TagSpecifications: [{ ResourceType: "vpc", Tags: [{ Key: "Name", Value: "protocols" }] }],
      })
      const { Vpcs } = await client.send("DescribeVpcs", {
        Filters: [{ Name: "tag:Name", Values: ["protocols"] }],
      })
      assert.deepEqual(
        (Vpcs as { CidrBlock: string }[]).map((vpc) => vpc.CidrBlock),
        ["10.42.0.0/16"],
      )
    },
  },
  {
    protocol: "smithy.protocols#rpcv2Cbor",
    service: "cloudwatch",
    async run(client) {
      await client.send("PutMetricData", {
        Namespace: "Protocols",
        MetricData: [{ MetricName: "cbor", Value: 1, Timestamp: new Date() }],
      })
      const { Metrics } = await client.send("ListMetrics", { Namespace: "Protocols" })
      assert.deepEqual(
        (Metrics as { MetricName: string }[]).map((metric) => metric.MetricName),
        ["cbor"],
      )
    },
  },
]

describe("every protocol round-trips", { skip: skipWithoutEmulator }, () => {
  let emulator: RealEmulator

  before(async () => {
    emulator = await startRealEmulator()
  })

  after(async () => {
    await emulator.stop()
  })

  for (const roundTrip of roundTrips) {
    test(`${roundTrip.protocol} (${roundTrip.service})`, async () => {
      const release = emulator.store.catalogFor(emulator.instance.release)
      const document = await emulator.store.document(release, roundTrip.service)
      const service = new SdkService(document, roundTrip.protocol)
      const connection = await emulator.instance.connection()
      await roundTrip.run(clientFor(connection, "us-east-1", service))
    })
  }
})
