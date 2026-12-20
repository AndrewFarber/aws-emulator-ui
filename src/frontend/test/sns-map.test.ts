// SNS's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { Jsonified, SNS } from "../src/api/sdk.ts"
import { subscription, topic, topicDetails, topicSendStatement } from "../src/api/sns/map.ts"
import { arnName } from "../src/lib/arn.ts"

const topicArn = "arn:aws:sns:us-east-1:000000000000:orders"
const queueArn = "arn:aws:sqs:us-east-1:000000000000:orders-queue"

test("a topic's name is the last part of its ARN", () => {
  assert.equal(arnName(topicArn), "orders")
  const listed: Jsonified<SNS.Topic> = { TopicArn: topicArn }
  assert.deepEqual(topic(listed), { name: "orders", arn: topicArn })
})

test("a topic missing its ARN has empty name and ARN", () => {
  assert.deepEqual(topic({}), { name: "", arn: "" })
})

test("a topic's details come from its attributes", () => {
  const details = topicDetails(topicArn, {
    TopicArn: topicArn,
    DisplayName: "Orders",
    FifoTopic: "true",
    ContentBasedDeduplication: "true",
    SubscriptionsConfirmed: "2",
    SubscriptionsPending: "1",
    TracingConfig: "Active",
    KmsMasterKeyId: "alias/aws/sns",
    Policy: '{"Version":"2012-10-17"}',
    EffectiveDeliveryPolicy: '{"http":{}}',
    Owner: "000000000000",
  })
  assert.deepEqual(details, {
    arn: topicArn,
    displayName: "Orders",
    fifo: true,
    contentBasedDeduplication: true,
    confirmed: 2,
    pending: 1,
    tracing: "Active",
    kmsKeyId: "alias/aws/sns",
    policy: '{"Version":"2012-10-17"}',
    deliveryPolicy: '{"http":{}}',
    owner: "000000000000",
  })
})

test("a standard topic missing attributes has defaults", () => {
  assert.deepEqual(topicDetails(topicArn, {}), {
    arn: topicArn,
    displayName: "",
    fifo: false,
    contentBasedDeduplication: false,
    confirmed: 0,
    pending: 0,
    tracing: "PassThrough",
    kmsKeyId: undefined,
    policy: "",
    deliveryPolicy: undefined,
    owner: "",
  })
})

test("a subscription keeps its ARN, protocol, endpoint and topic", () => {
  const listed: Jsonified<SNS.Subscription> = {
    SubscriptionArn: `${topicArn}:6b0e71bd-7e97-4d97-80ce-4a0994e55286`,
    Owner: "000000000000",
    Protocol: "sqs",
    Endpoint: queueArn,
    TopicArn: topicArn,
  }
  assert.deepEqual(subscription(listed), {
    arn: `${topicArn}:6b0e71bd-7e97-4d97-80ce-4a0994e55286`,
    protocol: "sqs",
    endpoint: queueArn,
    topicArn,
  })
  assert.deepEqual(subscription({}), { arn: "", protocol: "", endpoint: "", topicArn: "" })
})

test("a queue's policy lets a topic send to it with a statement named after the topic", () => {
  assert.deepEqual(topicSendStatement(topicArn, queueArn), {
    Sid: `topic-subscription-${topicArn}`,
    Effect: "Allow",
    Principal: { Service: "sns.amazonaws.com" },
    Action: "sqs:SendMessage",
    Resource: queueArn,
    Condition: { ArnLike: { "aws:SourceArn": topicArn } },
  })
})
