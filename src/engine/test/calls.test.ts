// Calls against the real aws-emulator: the generic call over two wire
// protocols, errors, 501s, unions, file transfers, the KeyValueStore client,
// every S3 bucket setting the app edits, and DynamoDB from its catalogued model.

import assert from "node:assert/strict"
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { get } from "node:https"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"
import { fileURLToPath } from "node:url"

import { presign } from "../src/calls/presign.ts"
import { homeRegions } from "../src/calls/regions.ts"
import { download, putText, readObject, upload } from "../src/calls/transfers.ts"
import { EngineError } from "../src/errors.ts"
import { tempDir } from "./fixtures/helpers.ts"
import {
  type RealEmulator,
  skipWithoutEmulator,
  startRealEmulator,
} from "./fixtures/real-emulator.ts"

/** The body at an HTTPS URL, trusting the emulator's CA; rejects unless it answers 200. */
function fetchText(url: string, ca: string): Promise<string> {
  return new Promise((resolve, reject) => {
    get(url, { ca }, (response) => {
      let body = ""
      response.setEncoding("utf8")
      response.on("data", (chunk) => {
        body += chunk
      })
      response.on("end", () =>
        response.statusCode === 200
          ? resolve(body)
          : reject(new Error(`${response.statusCode}: ${body}`)),
      )
    }).on("error", reject)
  })
}

/**
 * One bucket setting the app's settings pages edit: its Put, Get and (when
 * S3 has one) Delete operation. Inputs name the bucket as {{bucket}}.
 */
interface SettingCase {
  put: string
  putInput: string
  get: string
  /** Appears in the Get's output once the setting is set. */
  want: string
  remove?: string
  /** Defaults to the Get's input. */
  removeInput?: string
  /** Prepares the bucket, such as enabling versioning for replication. */
  setup?: [string, string][]
  /** Replaces the bucket's CreateBucket input. */
  createInput?: string
}

const settingCases: SettingCase[] = [
  {
    put: "PutBucketPolicy",
    putInput: `{"Bucket":"{{bucket}}","Policy":"{\\"Version\\":\\"2012-10-17\\",\\"Statement\\":[{\\"Effect\\":\\"Deny\\",\\"Principal\\":\\"*\\",\\"Action\\":\\"s3:DeleteBucket\\",\\"Resource\\":\\"arn:aws:s3:::{{bucket}}\\"}]}"}`,
    get: "GetBucketPolicy",
    want: "s3:DeleteBucket",
    remove: "DeleteBucketPolicy",
  },
  {
    put: "PutPublicAccessBlock",
    putInput: `{"Bucket":"{{bucket}}","PublicAccessBlockConfiguration":{"BlockPublicAcls":true,"IgnorePublicAcls":true,"BlockPublicPolicy":true,"RestrictPublicBuckets":true}}`,
    get: "GetPublicAccessBlock",
    want: `"RestrictPublicBuckets":true`,
    remove: "DeletePublicAccessBlock",
  },
  {
    put: "PutBucketOwnershipControls",
    putInput: `{"Bucket":"{{bucket}}","OwnershipControls":{"Rules":[{"ObjectOwnership":"ObjectWriter"}]}}`,
    get: "GetBucketOwnershipControls",
    want: `"ObjectWriter"`,
    remove: "DeleteBucketOwnershipControls",
  },
  {
    // A public ACL needs the ownership that allows ACLs, and no block on
    // public ACLs, which new buckets have.
    setup: [
      [
        "PutBucketOwnershipControls",
        `{"Bucket":"{{bucket}}","OwnershipControls":{"Rules":[{"ObjectOwnership":"BucketOwnerPreferred"}]}}`,
      ],
      ["DeletePublicAccessBlock", `{"Bucket":"{{bucket}}"}`],
    ],
    put: "PutBucketAcl",
    putInput: `{"Bucket":"{{bucket}}","ACL":"public-read"}`,
    get: "GetBucketAcl",
    want: `"http://acs.amazonaws.com/groups/global/AllUsers"`,
  },
  {
    put: "PutBucketAbac",
    putInput: `{"Bucket":"{{bucket}}","AbacStatus":{"Status":"Enabled"}}`,
    get: "GetBucketAbac",
    want: `"Enabled"`,
  },
  {
    put: "PutBucketVersioning",
    putInput: `{"Bucket":"{{bucket}}","VersioningConfiguration":{"Status":"Enabled"}}`,
    get: "GetBucketVersioning",
    want: `"Status":"Enabled"`,
  },
  {
    put: "PutBucketEncryption",
    putInput: `{"Bucket":"{{bucket}}","ServerSideEncryptionConfiguration":{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"aws:kms"}}]}}`,
    get: "GetBucketEncryption",
    want: `"aws:kms"`,
    remove: "DeleteBucketEncryption",
  },
  {
    put: "PutBucketLifecycleConfiguration",
    putInput: `{"Bucket":"{{bucket}}","LifecycleConfiguration":{"Rules":[{"ID":"expire-logs","Status":"Enabled","Filter":{"Prefix":"logs/"},"Expiration":{"Days":30}}]}}`,
    get: "GetBucketLifecycleConfiguration",
    want: `"expire-logs"`,
    remove: "DeleteBucketLifecycle",
  },
  {
    setup: [
      [
        "PutBucketVersioning",
        `{"Bucket":"{{bucket}}","VersioningConfiguration":{"Status":"Enabled"}}`,
      ],
      ["CreateBucket", `{"Bucket":"{{bucket}}-copy"}`],
      [
        "PutBucketVersioning",
        `{"Bucket":"{{bucket}}-copy","VersioningConfiguration":{"Status":"Enabled"}}`,
      ],
    ],
    put: "PutBucketReplication",
    putInput: `{"Bucket":"{{bucket}}","ReplicationConfiguration":{"Role":"arn:aws:iam::000000000000:role/replication","Rules":[{"ID":"copy","Status":"Enabled","Priority":1,"Filter":{},"DeleteMarkerReplication":{"Status":"Disabled"},"Destination":{"Bucket":"arn:aws:s3:::{{bucket}}-copy"}}]}}`,
    get: "GetBucketReplication",
    want: `"copy"`,
    remove: "DeleteBucketReplication",
  },
  {
    createInput: `{"Bucket":"{{bucket}}","ObjectLockEnabledForBucket":true}`,
    put: "PutObjectLockConfiguration",
    putInput: `{"Bucket":"{{bucket}}","ObjectLockConfiguration":{"ObjectLockEnabled":"Enabled","Rule":{"DefaultRetention":{"Mode":"GOVERNANCE","Days":1}}}}`,
    get: "GetObjectLockConfiguration",
    want: `"GOVERNANCE"`,
  },
  {
    put: "PutBucketDefaultStorageClass",
    putInput: `{"Bucket":"{{bucket}}","DefaultStorageClassConfiguration":{"DefaultStorageClass":"INTELLIGENT_TIERING"}}`,
    get: "GetBucketDefaultStorageClass",
    want: `"INTELLIGENT_TIERING"`,
  },
  {
    put: "PutBucketAccelerateConfiguration",
    putInput: `{"Bucket":"{{bucket}}","AccelerateConfiguration":{"Status":"Enabled"}}`,
    get: "GetBucketAccelerateConfiguration",
    want: `"Status":"Enabled"`,
  },
  {
    put: "PutBucketRequestPayment",
    putInput: `{"Bucket":"{{bucket}}","RequestPaymentConfiguration":{"Payer":"Requester"}}`,
    get: "GetBucketRequestPayment",
    want: `"Requester"`,
  },
  {
    put: "PutBucketTagging",
    putInput: `{"Bucket":"{{bucket}}","Tagging":{"TagSet":[{"Key":"team","Value":"settings"}]}}`,
    get: "GetBucketTagging",
    want: `"settings"`,
    remove: "DeleteBucketTagging",
  },
  {
    put: "PutBucketCors",
    putInput: `{"Bucket":"{{bucket}}","CORSConfiguration":{"CORSRules":[{"AllowedMethods":["GET"],"AllowedOrigins":["https://example.com"]}]}}`,
    get: "GetBucketCors",
    want: `"https://example.com"`,
    remove: "DeleteBucketCors",
  },
  {
    put: "PutBucketWebsite",
    putInput: `{"Bucket":"{{bucket}}","WebsiteConfiguration":{"IndexDocument":{"Suffix":"index.html"}}}`,
    get: "GetBucketWebsite",
    want: `"index.html"`,
    remove: "DeleteBucketWebsite",
  },
  {
    put: "PutBucketNotificationConfiguration",
    putInput: `{"Bucket":"{{bucket}}","NotificationConfiguration":{"EventBridgeConfiguration":{}}}`,
    get: "GetBucketNotificationConfiguration",
    want: `"EventBridgeConfiguration":{}`,
  },
  {
    setup: [["CreateBucket", `{"Bucket":"{{bucket}}-logs"}`]],
    put: "PutBucketLogging",
    putInput: `{"Bucket":"{{bucket}}","BucketLoggingStatus":{"LoggingEnabled":{"TargetBucket":"{{bucket}}-logs","TargetPrefix":"access/"}}}`,
    get: "GetBucketLogging",
    want: `"access/"`,
  },
  {
    put: "PutBucketAnalyticsConfiguration",
    putInput: `{"Bucket":"{{bucket}}","Id":"report","AnalyticsConfiguration":{"Id":"report","Filter":{"Prefix":"logs/"},"StorageClassAnalysis":{}}}`,
    get: "ListBucketAnalyticsConfigurations",
    want: `"report"`,
    remove: "DeleteBucketAnalyticsConfiguration",
    removeInput: `{"Bucket":"{{bucket}}","Id":"report"}`,
  },
  {
    setup: [["CreateBucket", `{"Bucket":"{{bucket}}-inventory"}`]],
    put: "PutBucketInventoryConfiguration",
    putInput: `{"Bucket":"{{bucket}}","Id":"weekly","InventoryConfiguration":{"Id":"weekly","IsEnabled":true,"IncludedObjectVersions":"Current","Schedule":{"Frequency":"Weekly"},"Destination":{"S3BucketDestination":{"Bucket":"arn:aws:s3:::{{bucket}}-inventory","Format":"CSV"}}}}`,
    get: "ListBucketInventoryConfigurations",
    want: `"weekly"`,
    remove: "DeleteBucketInventoryConfiguration",
    removeInput: `{"Bucket":"{{bucket}}","Id":"weekly"}`,
  },
  {
    put: "PutBucketMetricsConfiguration",
    putInput: `{"Bucket":"{{bucket}}","Id":"all","MetricsConfiguration":{"Id":"all"}}`,
    get: "ListBucketMetricsConfigurations",
    want: `"all"`,
    remove: "DeleteBucketMetricsConfiguration",
    removeInput: `{"Bucket":"{{bucket}}","Id":"all"}`,
  },
  {
    put: "PutBucketIntelligentTieringConfiguration",
    putInput: `{"Bucket":"{{bucket}}","Id":"archive","IntelligentTieringConfiguration":{"Id":"archive","Status":"Enabled","Tierings":[{"Days":90,"AccessTier":"ARCHIVE_ACCESS"}]}}`,
    get: "ListBucketIntelligentTieringConfigurations",
    want: `"archive"`,
    remove: "DeleteBucketIntelligentTieringConfiguration",
    removeInput: `{"Bucket":"{{bucket}}","Id":"archive"}`,
  },
]

describe("calls to a real emulator", { skip: skipWithoutEmulator }, () => {
  let emulator: RealEmulator

  before(async () => {
    emulator = await startRealEmulator()
  })

  after(async () => {
    await emulator.stop()
  })

  async function call(
    service: string,
    operation: string,
    input?: unknown,
  ): Promise<Record<string, unknown>> {
    const result = await emulator.caller.call({
      instance: emulator.instance.id,
      region: "us-east-1",
      service,
      operation,
      input,
    })
    return result.output as Record<string, unknown>
  }

  async function rejectsWith(
    promise: Promise<unknown>,
    kind: string,
    code?: string,
  ): Promise<void> {
    await assert.rejects(promise, (error: unknown) => {
      assert.ok(error instanceof EngineError, String(error))
      assert.equal(error.kind, kind, error.message)
      if (code !== undefined) {
        assert.equal(error.code, code)
      }
      return true
    })
  }

  test("each region holds its own data; a global service's every region shares (rule 16)", async () => {
    const callIn = async (region: string, service: string, operation: string, input?: unknown) => {
      const result = await emulator.caller.call({
        instance: emulator.instance.id,
        region,
        service,
        operation,
        input,
      })
      return result.output as Record<string, unknown>
    }
    const queueUrls = async (region: string) =>
      ((await callIn(region, "sqs", "ListQueues", {})).QueueUrls as string[] | undefined) ?? []

    const created = await callIn("eu-west-1", "sqs", "CreateQueue", { QueueName: "region-test" })
    assert.deepEqual(await queueUrls("eu-west-1"), [created.QueueUrl])
    assert.deepEqual(await queueUrls("us-east-1"), [], "a queue made in eu-west-1 is in us-east-1")

    await callIn("us-east-1", "iam", "CreateRole", {
      RoleName: "region-test",
      AssumeRolePolicyDocument: '{"Version":"2012-10-17","Statement":[]}',
    })
    const roles = (await callIn("eu-west-1", "iam", "ListRoles", {})).Roles as {
      RoleName: string
    }[]
    assert.ok(
      roles.some((role) => role.RoleName === "region-test"),
      "IAM isn't global",
    )

    await callIn("eu-west-1", "sqs", "DeleteQueue", { QueueUrl: created.QueueUrl })
    await callIn("us-east-1", "iam", "DeleteRole", { RoleName: "region-test" })
    await rejectsWith(callIn("eu-west-1\n", "sqs", "ListQueues", {}), "invalid")
  })

  test("every global service with a write is global: made in its home region, read in another", async () => {
    const callIn = async (region: string, service: string, operation: string, input?: unknown) => {
      const result = await emulator.caller.call({
        instance: emulator.instance.id,
        region,
        service,
        operation,
        input,
      })
      return result.output as Record<string, unknown>
    }
    const identity = await callIn("us-east-1", "sts", "GetCallerIdentity", {})
    const account = identity.Account as string
    const contact = {
      FirstName: "Region",
      LastName: "Test",
      ContactType: "PERSON",
      AddressLine1: "1 Main St",
      City: "Seattle",
      State: "WA",
      CountryCode: "US",
      ZipCode: "98101",
      PhoneNumber: "+1.2065550100",
      Email: "region-test@example.com",
    }
    /** Each makes something in the service's home region and returns what names it. */
    const writes: Record<string, (home: string) => Promise<string>> = {
      account: async (home) => {
        await callIn(home, "account", "PutContactInformation", {
          ContactInformation: {
            FullName: "Region Test",
            AddressLine1: "1 Main St",
            City: "Seattle",
            StateOrRegion: "WA",
            PostalCode: "98101",
            CountryCode: "US",
            PhoneNumber: "+12065550100",
          },
        })
        return "Region Test"
      },
      budgets: async (home) => {
        await callIn(home, "budgets", "CreateBudget", {
          AccountId: account,
          Budget: {
            BudgetName: "region-test",
            BudgetLimit: { Amount: "10", Unit: "USD" },
            TimeUnit: "MONTHLY",
            BudgetType: "COST",
          },
        })
        return "region-test"
      },
      cloudfront: async (home) => {
        const made = await callIn(home, "cloudfront", "CreateCachePolicy", {
          CachePolicyConfig: {
            Name: "region-test",
            MinTTL: 0,
            ParametersInCacheKeyAndForwardedToOrigin: {
              EnableAcceptEncodingGzip: false,
              HeadersConfig: { HeaderBehavior: "none" },
              CookiesConfig: { CookieBehavior: "none" },
              QueryStringsConfig: { QueryStringBehavior: "none" },
            },
          },
        })
        return (made.CachePolicy as { Id: string }).Id
      },
      cloudfrontkeyvaluestore: async (home) => {
        const made = await callIn(home, "cloudfront", "CreateKeyValueStore", {
          Name: "region-test",
        })
        return (made.KeyValueStore as { ARN: string }).ARN
      },
      costexplorer: async (home) => {
        const made = await callIn(home, "costexplorer", "CreateCostCategoryDefinition", {
          Name: "region-test",
          RuleVersion: "CostCategoryExpression.v1",
          Rules: [
            { Value: "v", Rule: { Dimensions: { Key: "LINKED_ACCOUNT", Values: [account] } } },
          ],
        })
        return made.CostCategoryArn as string
      },
      globalaccelerator: async (home) => {
        const made = await callIn(home, "globalaccelerator", "CreateAccelerator", {
          Name: "region-test",
          IdempotencyToken: "region-test",
        })
        return (made.Accelerator as { AcceleratorArn: string }).AcceleratorArn
      },
      iam: async (home) => {
        await callIn(home, "iam", "CreateUser", { UserName: "region-test" })
        return "region-test"
      },
      networkmanager: async (home) => {
        const made = await callIn(home, "networkmanager", "CreateGlobalNetwork", {
          Description: "region-test",
        })
        return (made.GlobalNetwork as { GlobalNetworkId: string }).GlobalNetworkId
      },
      organizations: async (home) => {
        // Releases before 1.0.1407 start the account in an organization another
        // account runs; later ones start it in none.
        await callIn(home, "organizations", "LeaveOrganization", {}).catch((error: unknown) => {
          if ((error as { code?: string }).code !== "AWSOrganizationsNotInUseException") {
            throw error
          }
        })
        const made = await callIn(home, "organizations", "CreateOrganization", {
          FeatureSet: "ALL",
        })
        return (made.Organization as { Id: string }).Id
      },
      route53: async (home) => {
        const made = await callIn(home, "route53", "CreateHostedZone", {
          Name: "region-test.example.com",
          CallerReference: "region-test",
        })
        return (made.HostedZone as { Id: string }).Id
      },
      route53domains: async (home) => {
        await callIn(home, "route53domains", "RegisterDomain", {
          DomainName: "region-test-domain.com",
          DurationInYears: 1,
          AdminContact: contact,
          RegistrantContact: contact,
          TechContact: contact,
        })
        return "region-test-domain.com"
      },
      route53recoverycontrolconfig: async (home) => {
        const made = await callIn(home, "route53recoverycontrolconfig", "CreateCluster", {
          ClusterName: "region-test",
          ClientToken: "region-test",
        })
        return (made.Cluster as { ClusterArn: string }).ClusterArn
      },
      shield: async (home) => {
        await callIn(home, "shield", "CreateSubscription", {})
        await callIn(home, "shield", "CreateProtectionGroup", {
          ProtectionGroupId: "region-test",
          Aggregation: "SUM",
          Pattern: "ALL",
        })
        return "region-test"
      },
      waf: async (home) => {
        const token = await callIn(home, "waf", "GetChangeToken", {})
        await callIn(home, "waf", "CreateIPSet", {
          Name: "region-test",
          ChangeToken: token.ChangeToken,
        })
        return "region-test"
      },
    }
    /** Each reads, in another region, where the write shows. */
    const reads: Record<string, (region: string, made: string) => Promise<unknown>> = {
      account: (region) => callIn(region, "account", "GetContactInformation", {}),
      budgets: (region) => callIn(region, "budgets", "DescribeBudgets", { AccountId: account }),
      cloudfront: (region) => callIn(region, "cloudfront", "ListCachePolicies", { Type: "custom" }),
      cloudfrontkeyvaluestore: (region, arn) =>
        callIn(region, "cloudfrontkeyvaluestore", "DescribeKeyValueStore", { KvsARN: arn }),
      costexplorer: (region) => callIn(region, "costexplorer", "ListCostCategoryDefinitions", {}),
      globalaccelerator: (region) => callIn(region, "globalaccelerator", "ListAccelerators", {}),
      iam: (region) => callIn(region, "iam", "ListUsers", {}),
      networkmanager: (region) => callIn(region, "networkmanager", "DescribeGlobalNetworks", {}),
      organizations: (region) => callIn(region, "organizations", "DescribeOrganization", {}),
      route53: (region) => callIn(region, "route53", "ListHostedZones", {}),
      route53domains: (region) => callIn(region, "route53domains", "ListDomains", {}),
      route53recoverycontrolconfig: (region) =>
        callIn(region, "route53recoverycontrolconfig", "ListClusters", {}),
      shield: (region) => callIn(region, "shield", "ListProtectionGroups", {}),
      waf: (region) => callIn(region, "waf", "ListIPSets", {}),
    }
    // Health and Support refuse every call without a support plan (SubscriptionRequiredException),
    // and nothing the emulator implements gives one: AWS's own docs make them global.
    const untestable = ["health", "support"]
    assert.deepEqual(
      [...Object.keys(writes), ...untestable].sort(),
      Object.keys(homeRegions).sort(),
      "every global service is checked here, or named untestable",
    )
    for (const [service, write] of Object.entries(writes)) {
      const home = homeRegions[service]
      const made = await write(home)
      const elsewhere = home === "eu-west-1" ? "us-east-1" : "eu-west-1"
      const read = await reads[service](elsewhere, made)
      assert.ok(JSON.stringify(read).includes(made), `${service} isn't global: ${made}`)
    }
  })

  test("S3 over restXml: create, list, set and read a setting", async () => {
    await call("s3", "CreateBucket", { Bucket: "demo" })
    const listed = await call("s3", "ListBuckets")
    assert.deepEqual(
      (listed.Buckets as { Name: string }[]).map((b) => b.Name),
      ["demo"],
    )
    await call("s3", "PutBucketVersioning", {
      Bucket: "demo",
      VersioningConfiguration: { Status: "Enabled" },
    })
    assert.equal((await call("s3", "GetBucketVersioning", { Bucket: "demo" })).Status, "Enabled")
  })

  test("DynamoDB, from its catalogued model alone: create a table, list it", async () => {
    await call("dynamodb", "CreateTable", {
      TableName: "things",
      AttributeDefinitions: [{ AttributeName: "id", AttributeType: "S" }],
      KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
      BillingMode: "PAY_PER_REQUEST",
    })
    const listed = await call("dynamodb", "ListTables")
    assert.deepEqual(listed.TableNames, ["things"])
  })

  test("an instance error keeps its code: 404 NoSuchBucket", async () => {
    await rejectsWith(
      call("s3", "GetBucketVersioning", { Bucket: "no-such-bucket" }),
      "notFound",
      "NoSuchBucket",
    )
  })

  test("every operation the catalog says isn't implemented answers 501", async () => {
    const description = await emulator.store.describeService(
      emulator.store.catalogFor(emulator.instance.release),
      "s3",
    )
    // Inputs with the members the SDK needs before it sends anything.
    const inputs: Record<string, unknown> = {
      CreateBucketMetadataTableConfiguration: {
        Bucket: "demo",
        MetadataTableConfiguration: {
          S3TablesDestination: {
            TableBucketArn: "arn:aws:s3tables:us-east-1:000000000000:bucket/tables",
            TableName: "journal",
          },
        },
      },
      WriteGetObjectResponse: { RequestRoute: "route", RequestToken: "token" },
    }
    let checked = 0
    for (const operation of description.operations.filter((o) => !o.implemented)) {
      try {
        await call("s3", operation.name, inputs[operation.name] ?? { Bucket: "demo" })
        assert.fail(`${operation.name} succeeded`)
      } catch (error) {
        assert.ok(error instanceof EngineError, String(error))
        if (error.kind === "invalid" && error.message.includes("streams")) {
          continue // a JSON call can't send it at all
        }
        assert.equal(error.kind, "unsupported", `${operation.name}: ${error.message}`)
        // Its message names the release, so a console's alert says whose it is.
        assert.ok(
          error.message.startsWith(
            `AWS Emulator ${emulator.instance.release} doesn't implement s3 ${operation.name}`,
          ),
          error.message,
        )
        checked += 1
      }
    }
    assert.ok(checked > 0, "checked no operations")
  })

  test("a union goes in and comes back by member name", async () => {
    await call("s3", "PutBucketAnalyticsConfiguration", {
      Bucket: "demo",
      Id: "logs",
      AnalyticsConfiguration: { Id: "logs", Filter: { Prefix: "logs/" }, StorageClassAnalysis: {} },
    })
    const got = await call("s3", "GetBucketAnalyticsConfiguration", { Bucket: "demo", Id: "logs" })
    const configuration = got.AnalyticsConfiguration as { Filter: { Prefix: string } }
    assert.equal(configuration.Filter.Prefix, "logs/")
  })

  test("SQS over JSON goes through the same generic call", async () => {
    const created = await call("sqs", "CreateQueue", {
      QueueName: "generic",
      Attributes: { VisibilityTimeout: "5" },
    })
    const QueueUrl = created.QueueUrl as string
    assert.match(QueueUrl, /\/generic$/)
    await call("sqs", "SendMessage", {
      QueueUrl,
      MessageBody: "hello",
      MessageAttributes: { team: { DataType: "String", StringValue: "x" } },
    })
    const received = await call("sqs", "ReceiveMessage", {
      QueueUrl,
      MaxNumberOfMessages: 10,
      MessageAttributeNames: ["All"],
    })
    const [message] = received.Messages as {
      Body: string
      ReceiptHandle: string
      MessageAttributes: { team: { StringValue: string } }
    }[]
    assert.equal(message.Body, "hello")
    assert.equal(message.MessageAttributes.team.StringValue, "x")
    await call("sqs", "DeleteMessage", { QueueUrl, ReceiptHandle: message.ReceiptHandle })
    const attributes = (
      await call("sqs", "GetQueueAttributes", { QueueUrl, AttributeNames: ["All"] })
    ).Attributes as Record<string, string>
    assert.equal(attributes.ApproximateNumberOfMessages, "0")
    assert.equal(attributes.VisibilityTimeout, "5")
    await call("sqs", "PurgeQueue", { QueueUrl })
    await call("sqs", "DeleteQueue", { QueueUrl })
    assert.deepEqual((await call("sqs", "ListQueues", {})).QueueUrls ?? [], [])
  })

  // The SQS console's Show messages receives with a visibility timeout of 0, and
  // counts on the messages staying visible (1.0.1046 hid them for the queue's default).
  test("SQS: a receive with VisibilityTimeout 0 leaves the messages visible", async () => {
    const created = await call("sqs", "CreateQueue", {
      QueueName: "peek",
      Attributes: { VisibilityTimeout: "30" },
    })
    const QueueUrl = created.QueueUrl as string
    await call("sqs", "SendMessage", { QueueUrl, MessageBody: "one" })
    await call("sqs", "SendMessage", { QueueUrl, MessageBody: "two" })
    const peeked = await call("sqs", "ReceiveMessage", {
      QueueUrl,
      MaxNumberOfMessages: 10,
      VisibilityTimeout: 0,
    })
    assert.equal((peeked.Messages as unknown[]).length, 2)
    const attributes = (
      await call("sqs", "GetQueueAttributes", {
        QueueUrl,
        AttributeNames: ["ApproximateNumberOfMessages", "ApproximateNumberOfMessagesNotVisible"],
      })
    ).Attributes as Record<string, string>
    assert.equal(attributes.ApproximateNumberOfMessages, "2")
    assert.equal(attributes.ApproximateNumberOfMessagesNotVisible, "0")
    await call("sqs", "DeleteQueue", { QueueUrl })
  })

  test("streaming operations, unknown operations and services are refused", async () => {
    await rejectsWith(call("s3", "GetObject", { Bucket: "demo", Key: "x" }), "invalid")
    await rejectsWith(call("s3", "NoSuchOperation"), "notFound")
    await rejectsWith(call("nosuchservice", "ListThings"), "notFound")
    await rejectsWith(call("s3", "CreateBucket", { Bucket: "demo", Colour: "blue" }), "invalid")
  })

  test("the KeyValueStore client reaches the instance's own host, signed with SigV4", async () => {
    const created = await call("cloudfront", "CreateKeyValueStore", { Name: "emulator-ui-test" })
    const arn = (created.KeyValueStore as { ARN: string }).ARN
    const described = await call("cloudfrontkeyvaluestore", "DescribeKeyValueStore", {
      KvsARN: arn,
    })
    assert.equal(described.KvsARN, arn)
  })

  test("files upload and download; a failed download leaves no file", async () => {
    const client = await emulator.caller.client(emulator.instance, "us-east-1", "s3")
    const folder = tempDir()
    const source = join(folder, "hello.txt")
    writeFileSync(source, "hello from emulator-ui")
    const params = {
      instance: emulator.instance.id,
      region: "us-east-1",
      bucket: "demo",
      key: "greetings/hello.txt",
    }
    await upload(client, { ...params, path: source, contentType: "text/plain" })

    const destination = join(folder, "downloaded.txt")
    const size = await download(client, { ...params, path: destination })
    assert.equal(readFileSync(destination, "utf8"), "hello from emulator-ui")
    assert.equal(size, "hello from emulator-ui".length)

    const empty = tempDir()
    await rejectsWith(
      download(client, { ...params, key: "no/such/key", path: join(empty, "missing.txt") }),
      "notFound",
    )
    assert.deepEqual(readdirSync(empty), [])
    assert.deepEqual(readdirSync(folder).sort(), ["downloaded.txt", "hello.txt"])
  })

  test("typed text becomes an object; its start reads back, cut at maxBytes", async () => {
    const client = await emulator.caller.client(emulator.instance, "us-east-1", "s3")
    const params = {
      instance: emulator.instance.id,
      region: "us-east-1",
      bucket: "demo",
      key: "seed/order.json",
    }
    await putText(client, { ...params, text: '{"order": 42}', contentType: "application/json" })

    const whole = await readObject(client, params)
    assert.equal(Buffer.from(whole.base64, "base64").toString(), '{"order": 42}')
    assert.equal(whole.size, 13)
    assert.equal(whole.truncated, false)
    assert.equal(whole.contentType, "application/json")

    const start = await readObject(client, { ...params, maxBytes: 5 })
    assert.equal(Buffer.from(start.base64, "base64").toString(), '{"ord')
    assert.equal(start.size, 13)
    assert.equal(start.truncated, true)

    // An empty object has no range to read.
    await putText(client, { ...params, key: "seed/empty.txt", text: "" })
    const empty = await readObject(client, { ...params, key: "seed/empty.txt" })
    assert.deepEqual([empty.base64, empty.size, empty.truncated], ["", 0, false])

    await rejectsWith(readObject(client, { ...params, key: "no/such/key" }), "notFound")
    await rejectsWith(readObject(client, { ...params, maxBytes: 0 }), "invalid")
    await rejectsWith(
      putText(client, { ...params, text: "x".repeat(10 * 1024 ** 2 + 1) }),
      "invalid",
    )
  })

  test("a presigned URL fetches the object without the instance's keys", async () => {
    const client = await emulator.caller.client(emulator.instance, "us-east-1", "s3")
    const connection = await emulator.instance.connection()
    const params = {
      instance: emulator.instance.id,
      region: "us-east-1",
      bucket: "demo",
      key: "shared/a b+c (1)!*'.txt",
    }
    await putText(client, { ...params, text: "shared" })

    const { url } = await presign(connection, { ...params, expiresIn: 900 })
    assert.match(url, /X-Amz-Expires=900/)
    assert.equal(await fetchText(url, connection.ca), "shared")

    await rejectsWith(presign(connection, { ...params, expiresIn: 0 }), "invalid")
    await rejectsWith(presign(connection, { ...params, expiresIn: 604801 }), "invalid")
  })

  test("DeleteObjects deletes several keys in one call", async () => {
    const client = await emulator.caller.client(emulator.instance, "us-east-1", "s3")
    const params = { instance: emulator.instance.id, region: "us-east-1", bucket: "demo" }
    await putText(client, { ...params, key: "bulk/1.txt", text: "1" })
    await putText(client, { ...params, key: "bulk/2.txt", text: "2" })
    const output = await call("s3", "DeleteObjects", {
      Bucket: "demo",
      Delete: { Objects: [{ Key: "bulk/1.txt" }, { Key: "bulk/2.txt" }], Quiet: true },
    })
    assert.deepEqual((output as { Errors?: unknown[] }).Errors ?? [], [])
    const listed = await call("s3", "ListObjectsV2", { Bucket: "demo", Prefix: "bulk/" })
    assert.equal((listed as { KeyCount?: number }).KeyCount ?? 0, 0)
  })

  test("a folder can't be uploaded", async () => {
    const client = await emulator.caller.client(emulator.instance, "us-east-1", "s3")
    const folder = join(tempDir(), "folder")
    mkdirSync(folder)
    await rejectsWith(
      upload(client, {
        instance: emulator.instance.id,
        region: "us-east-1",
        bucket: "demo",
        key: "folder",
        path: folder,
      }),
      "invalid",
    )
  })

  describe("every bucket setting the app edits round-trips", () => {
    for (const [i, setting] of settingCases.entries()) {
      test(setting.put, async () => {
        const prefix = `settings-${setting.put.slice(3).toLowerCase()}`
          .slice(0, 50)
          .replace(/-+$/, "")
        const bucket = `${prefix}-${i}`
        const fill = (input: string) =>
          JSON.parse(input.replaceAll("{{bucket}}", bucket)) as unknown
        const send = (operation: string, input: string) => call("s3", operation, fill(input))
        await send("CreateBucket", setting.createInput ?? `{"Bucket":"{{bucket}}"}`)
        for (const [operation, input] of setting.setup ?? []) {
          await send(operation, input)
        }
        const getInput = `{"Bucket":"{{bucket}}"}`
        await send(setting.put, setting.putInput)
        const got = JSON.stringify(await send(setting.get, getInput))
        assert.ok(got.includes(setting.want), `${setting.get} after ${setting.put} = ${got}`)
        if (!setting.remove) {
          return
        }
        await send(setting.remove, setting.removeInput ?? getInput)
        try {
          const after = JSON.stringify(await send(setting.get, getInput))
          assert.ok(
            !after.includes(setting.want),
            `${setting.get} after ${setting.remove} = ${after}`,
          )
        } catch (error) {
          // A 404 saying it isn't set is fine; the bucket must still be there.
          assert.ok(error instanceof EngineError && error.kind === "notFound", String(error))
          assert.notEqual(error.code, "NoSuchBucket")
        }
      })
    }
  })
})

test("the round trips cover every Put operation in the app's settings specs", () => {
  const specs = readFileSync(
    fileURLToPath(new URL("../../frontend/src/features/s3/settings/specs.ts", import.meta.url)),
    "utf8",
  )
  const puts = [...specs.matchAll(/\bput: "([A-Za-z]+)"/g)].map((match) => match[1])
  assert.ok(puts.length > 0, "found no put operations in specs.ts")
  const tested = settingCases.map((setting) => setting.put)
  for (const put of puts) {
    assert.ok(
      tested.includes(put),
      `the app's settings call ${put}, which has no round-trip case here`,
    )
  }
})
