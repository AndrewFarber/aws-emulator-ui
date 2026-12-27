// What a test invokes a function with, and what its log says about the run:
// event templates shaped as other services send them (the probe saw S3's and
// SQS's arrive in these shapes), and the REPORT line read into numbers. Plain
// functions, no React, so `just test-frontend` tests them under plain Node.

/** Where a template's ARNs and URLs point. */
export type EventPlace = { region: string; account: string }

/** One template: its label, and the event as indented JSON for a place. */
export type EventTemplate = { id: string; label: string; event: (place: EventPlace) => string }

/** Indented JSON, as the event editor shows it. */
function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

const now = "2026-01-01T00:00:00.000Z"

export const eventTemplates: EventTemplate[] = [
  { id: "hello", label: "Hello world", event: () => pretty({ hello: "world" }) },
  {
    id: "sqs",
    label: "SQS message",
    event: ({ region, account }) =>
      pretty({
        Records: [
          {
            messageId: "059f36b4-87a3-44ab-83d2-661975830a7d",
            receiptHandle: "AQEBwJnKyrHigUMZj6rYigCgxlaS3SLy0a",
            body: "Hello from SQS!",
            attributes: {
              ApproximateReceiveCount: "1",
              SentTimestamp: "1767225600000",
              SenderId: account,
              ApproximateFirstReceiveTimestamp: "1767225600001",
            },
            messageAttributes: {},
            md5OfBody: "7b270e59b47ff90a553787216d55d91d",
            eventSource: "aws:sqs",
            eventSourceARN: `arn:aws:sqs:${region}:${account}:my-queue`,
            awsRegion: region,
          },
        ],
      }),
  },
  {
    id: "s3",
    label: "S3 object created",
    event: ({ region }) =>
      pretty({
        Records: [
          {
            eventVersion: "2.1",
            eventSource: "aws:s3",
            awsRegion: region,
            eventTime: now,
            eventName: "ObjectCreated:Put",
            s3: {
              s3SchemaVersion: "1.0",
              bucket: { name: "my-bucket", arn: "arn:aws:s3:::my-bucket" },
              object: {
                key: "uploads/hello.txt",
                size: 12,
                eTag: "6f5902ac237024bdd0c176cb93063dc4",
              },
            },
          },
        ],
      }),
  },
  {
    id: "sns",
    label: "SNS notification",
    event: ({ region, account }) =>
      pretty({
        Records: [
          {
            EventSource: "aws:sns",
            EventVersion: "1.0",
            EventSubscriptionArn: `arn:aws:sns:${region}:${account}:my-topic:2bcfbf39-05c3-41de-beaa-fcfcc21c8f55`,
            Sns: {
              Type: "Notification",
              MessageId: "95df01b4-ee98-5cb9-9903-4c221d41eb5e",
              TopicArn: `arn:aws:sns:${region}:${account}:my-topic`,
              Subject: "Hello",
              Message: "Hello from SNS!",
              Timestamp: now,
              MessageAttributes: {},
            },
          },
        ],
      }),
  },
  {
    id: "eventbridge",
    label: "EventBridge event",
    event: ({ region, account }) =>
      pretty({
        version: "0",
        id: "6a7e8feb-b491-4cf7-a9f1-bf3703467718",
        "detail-type": "OrderPlaced",
        source: "my.app",
        account,
        time: now,
        region,
        resources: [],
        detail: { orderId: "1234" },
      }),
  },
  {
    id: "http",
    label: "API Gateway HTTP API (2.0)",
    event: ({ account }) =>
      pretty({
        version: "2.0",
        routeKey: "GET /hello",
        rawPath: "/hello",
        rawQueryString: "name=me",
        headers: { accept: "application/json", host: "abc123.execute-api.localhost" },
        queryStringParameters: { name: "me" },
        requestContext: {
          accountId: account,
          apiId: "abc123",
          domainName: "abc123.execute-api.localhost",
          http: { method: "GET", path: "/hello", protocol: "HTTP/1.1", sourceIp: "127.0.0.1" },
          requestId: "JKJaXmPLvHcESHA=",
          routeKey: "GET /hello",
          stage: "$default",
          time: "01/Jan/2026:00:00:00 +0000",
          timeEpoch: 1767225600000,
        },
        isBase64Encoded: false,
      }),
  },
]

/** What the REPORT line says about one invocation, in milliseconds and megabytes. */
export type InvocationReport = {
  durationMs: number
  billedMs: number
  memoryMb: number
  maxMemoryMb: number
  /** Set on a cold start: the time the runtime took to load the code. */
  initMs?: number
}

/** The number after a label in a REPORT line, such as "Duration: 13.11 ms". */
function numberAfter(line: string, label: string): number | undefined {
  const at = line.indexOf(`${label}: `)
  if (at < 0) return undefined
  const value = Number.parseFloat(line.slice(at + label.length + 2))
  return Number.isNaN(value) ? undefined : value
}

/** The last REPORT line of a log tail, read into numbers; undefined without one. */
export function readReport(logTail: string): InvocationReport | undefined {
  const line = logTail
    .split("\n")
    .filter((l) => l.startsWith("REPORT "))
    .pop()
  if (!line) return undefined
  const durationMs = numberAfter(line, "Duration")
  const billedMs = numberAfter(line, "Billed Duration")
  const memoryMb = numberAfter(line, "Memory Size")
  const maxMemoryMb = numberAfter(line, "Max Memory Used")
  if (durationMs === undefined || billedMs === undefined) return undefined
  if (memoryMb === undefined || maxMemoryMb === undefined) return undefined
  const initMs = numberAfter(line, "Init Duration")
  return {
    durationMs,
    billedMs,
    memoryMb,
    maxMemoryMb,
    ...(initMs === undefined ? {} : { initMs }),
  }
}
