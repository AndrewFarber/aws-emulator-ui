// Capture in one region of an instance (ontology rule 15): a KMS key, an SQS
// queue and a forwarder function there, and one IAM role for every region, each
// named and tagged as AWS Emulator UI's, and every user pool in that region
// with its custom sender triggers pointing at that region's function. Every
// function here takes calls bound to one region (CallInstance). Cognito
// hands the function each code it would have sent, encrypted under the key; the
// function puts the trigger event on the queue as it is; the engine reads the
// queue, decrypts each code (encryption-sdk.ts) and keeps it in the inbox.
//
// The emulator delivers nothing outside itself, so this is the only way its
// Cognito codes become readable: no operation returns them.

import { EngineError } from "../errors.ts"
import {
  captureForwarder,
  captureName,
  type InboxMessage,
  type PoolCapture,
  type ServiceID,
} from "../protocol.ts"
import { decryptMessage, readEncryptedMessage } from "./encryption-sdk.ts"
import { zipOneFile } from "./zip.ts"

/**
 * Sends one operation to the instance capture is on, in one region (a global
 * service's in its home region), with JSON input and output.
 */
export type CallInstance = (
  service: ServiceID,
  operation: string,
  input?: unknown,
) => Promise<Record<string, unknown>>

const keyAlias = `alias/${captureName}`
const roleName = captureForwarder
/**
 * The name the forwarder had before capture followed each pool's region: one
 * function, in the run folder's region. Still recognised and deleted.
 */
const singleRegionFunction = captureForwarder

/**
 * A region's forwarder's name. Each region's has its own: the emulator keeps
 * one function namespace for every region (1.0.1325 refuses a second function
 * of the same name in another region, unlike AWS).
 */
export function forwarderName(region: string): string {
  return `${captureForwarder}-${region}`
}
const policyName = "send-to-inbox"
/** The tag on everything capture creates, so the person can tell it from their own. */
const tagKey = "aws-emulator-ui"
const tagValue = "inbox"
/** The shortest wait before a KMS key is deleted that KMS allows. */
const keyDeletionDays = 7
const userPoolsPageSize = 60

/**
 * Puts each trigger event on the queue as it is. The emulator's Python
 * runtime has boto3 but no cryptography module, so decrypting happens in the
 * engine, not here.
 */
const forwarderSource = `import json
import os

import boto3

sqs = boto3.client("sqs")


def handler(event, context):
    sqs.send_message(QueueUrl=os.environ["QUEUE_URL"], MessageBody=json.dumps(event))
`

/** What capture set up in one region of an instance. */
export interface CaptureSetup {
  keyArn: string
  queueUrl: string
  functionArn: string
}

/** A custom sender trigger as Cognito's LambdaConfig holds it. */
interface CustomSender {
  LambdaVersion?: string
  LambdaArn?: string
}

/** The members of a pool's LambdaConfig capture reads and writes; it keeps the rest as they are. */
export interface LambdaConfig {
  CustomEmailSender?: CustomSender
  CustomSMSSender?: CustomSender
  KMSKeyID?: string
  [trigger: string]: unknown
}

/**
 * Whether the region has a user pool. Capture sets nothing up in a region
 * until it does, so an instance without one has no write call of capture's
 * (ontology rule 14 counts writes as activity). ListUserPools only reads.
 */
export async function hasUserPools(call: CallInstance, region: string): Promise<boolean> {
  const pools = await listPools(call, region)
  return pools.length > 0
}

/**
 * The regions the instance has enabled, from the Account service (a global
 * service, so any region's calls reach it). The emulator copies AWS's opt-in
 * regions: until one is enabled, SQS, KMS and Lambda refuse every call there
 * with InvalidClientTokenId, so capture can neither set up nor tear down in it.
 */
export async function enabledRegions(call: CallInstance): Promise<string[]> {
  const enabled: string[] = []
  let token: string | undefined
  do {
    const page = await call("account", "ListRegions", {
      RegionOptStatusContains: ["ENABLED", "ENABLED_BY_DEFAULT"],
      NextToken: token,
    })
    for (const region of (page.Regions ?? []) as Record<string, unknown>[]) {
      enabled.push(text(region.RegionName))
    }
    token = page.NextToken as string | undefined
  } while (token)
  return enabled
}

/** Sets capture up in the region (call's, named by region), or finds what an earlier run set up there. */
export async function setUpCapture(
  call: CallInstance,
  region: string,
  stopped: Stopped = () => false,
): Promise<CaptureSetup> {
  const keyArn = await captureKey(call)
  checkRunning(stopped)
  const queueUrl = await captureQueue(call)
  const queueArn = await attribute(call, queueUrl, "QueueArn")
  checkRunning(stopped)
  const roleArn = await captureRole(call, queueArn)
  checkRunning(stopped)
  const functionArn = await captureFunction(call, forwarderName(region), roleArn, queueUrl, stopped)
  return { keyArn, queueUrl, functionArn }
}

/** Whether the capture a setup runs for was stopped meanwhile, so the setup should give up. */
export type Stopped = () => boolean

/** Gives up a setup whose capture was stopped: nothing more is created for it. */
function checkRunning(stopped: Stopped): void {
  if (stopped()) {
    throw new EngineError("conflict", "capture was stopped while it was being set up")
  }
}

/**
 * Whether capture's forwarder is in the region: set up by this run of the app
 * or an earlier one (under its single-region name too).
 */
export async function forwarderExists(call: CallInstance, region: string): Promise<boolean> {
  for (const name of [forwarderName(region), singleRegionFunction]) {
    const found = await ignoreMissing(call("lambda", "GetFunction", { FunctionName: name }))
    if (found !== undefined) {
      return true
    }
  }
  return false
}

async function captureKey(call: CallInstance): Promise<string> {
  try {
    const described = await call("kms", "DescribeKey", { KeyId: keyAlias })
    return text(object(described.KeyMetadata).Arn)
  } catch (error) {
    if (!hasCode(error, "NotFoundException")) {
      throw error
    }
  }
  const created = await call("kms", "CreateKey", {
    Description: "AWS Emulator UI's inbox: Cognito encrypts each code it captures under this key",
    Tags: [{ TagKey: tagKey, TagValue: tagValue }],
  })
  const metadata = object(created.KeyMetadata)
  await call("kms", "CreateAlias", { AliasName: keyAlias, TargetKeyId: text(metadata.KeyId) })
  return text(metadata.Arn)
}

async function captureQueue(call: CallInstance): Promise<string> {
  const created = await call("sqs", "CreateQueue", {
    QueueName: captureName,
    tags: { [tagKey]: tagValue },
  })
  return text(created.QueueUrl)
}

async function attribute(call: CallInstance, queueUrl: string, name: string): Promise<string> {
  const got = await call("sqs", "GetQueueAttributes", {
    QueueUrl: queueUrl,
    AttributeNames: [name],
  })
  return text(object(got.Attributes)[name])
}

async function captureRole(call: CallInstance, queueArn: string): Promise<string> {
  let roleArn: string
  try {
    const got = await call("iam", "GetRole", { RoleName: roleName })
    roleArn = text(object(got.Role).Arn)
  } catch (error) {
    if (!hasCode(error, "NoSuchEntity")) {
      throw error
    }
    const created = await call("iam", "CreateRole", {
      RoleName: roleName,
      Description:
        "AWS Emulator UI's inbox forwarder: sends each Cognito trigger event to its queue",
      AssumeRolePolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Service: "lambda.amazonaws.com" },
            Action: "sts:AssumeRole",
          },
        ],
      }),
      Tags: [{ Key: tagKey, Value: tagValue }],
    })
    roleArn = text(object(created.Role).Arn)
  }
  // Written every time: putting the same policy again changes nothing. The one
  // role serves every region's forwarder, so it may send to capture's queue in any.
  await call("iam", "PutRolePolicy", {
    RoleName: roleName,
    PolicyName: policyName,
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [{ Effect: "Allow", Action: "sqs:SendMessage", Resource: inAnyRegion(queueArn) }],
    }),
  })
  return roleArn
}

/** An ARN with its region replaced by a wildcard: arn:aws:sqs:*:<account>:<queue>. */
export function inAnyRegion(arn: string): string {
  const parts = arn.split(":")
  parts[3] = "*"
  return parts.join(":")
}

async function captureFunction(
  call: CallInstance,
  functionName: string,
  roleArn: string,
  queueUrl: string,
  stopped: Stopped,
): Promise<string> {
  let functionArn: string
  try {
    const got = await call("lambda", "GetFunction", { FunctionName: functionName })
    functionArn = text(object(got.Configuration).FunctionArn)
  } catch (error) {
    if (!hasCode(error, "ResourceNotFoundException")) {
      throw error
    }
    const zip = zipOneFile("forwarder.py", forwarderSource)
    const created = await call("lambda", "CreateFunction", {
      FunctionName: functionName,
      Description:
        "AWS Emulator UI's inbox: forwards each Cognito custom sender event to its queue",
      Runtime: "python3.13",
      Handler: "forwarder.handler",
      Role: roleArn,
      Code: { ZipFile: zip.toString("base64") },
      Environment: { Variables: { QUEUE_URL: queueUrl } },
      Tags: { [tagKey]: tagValue },
    })
    functionArn = text(created.FunctionArn)
    await addInvokePermission(call, functionArn)
  }
  // Cognito fails a sign-up whose trigger is still Pending, so pools are
  // pointed at the function only once it's Active.
  await waitUntilActive(call, functionArn, stopped)
  return functionArn
}

async function addInvokePermission(call: CallInstance, functionArn: string): Promise<void> {
  try {
    await call("lambda", "AddPermission", {
      FunctionName: functionArn,
      StatementId: "cognito-idp",
      Action: "lambda:InvokeFunction",
      Principal: "cognito-idp.amazonaws.com",
    })
  } catch (error) {
    // The statement is there already.
    if (!hasCode(error, "ResourceConflictException")) {
      throw error
    }
  }
}

async function waitUntilActive(
  call: CallInstance,
  functionArn: string,
  stopped: Stopped,
): Promise<void> {
  const deadline = Date.now() + 60_000
  for (;;) {
    checkRunning(stopped)
    const got = await call("lambda", "GetFunctionConfiguration", { FunctionName: functionArn })
    if (got.State === "Active") {
      return
    }
    if (got.State === "Failed") {
      throw new EngineError("instance", `the inbox forwarder failed: ${String(got.StateReason)}`)
    }
    if (Date.now() > deadline) {
      throw new EngineError("unavailable", "the inbox forwarder didn't become Active within 60 s")
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
}

/**
 * How a pool's custom sender triggers stand with capture: captured; captured
 * but under a key that isn't capture's current one (stale: the key was made
 * again); someone else's; or none.
 */
export type PoolTriggers = "captured" | "stale" | "theirs" | "none"

/**
 * Whether a function's ARN names capture's forwarder, whichever function by
 * that name it was: its region's (the region the ARN names), or the
 * single-region name it had before. Exact names only, so a function of the
 * person's that merely starts the same way stays theirs (rule 15).
 */
export function isCaptureFunction(arn: string | undefined): boolean {
  const [, , , region, , , name] = arn?.split(":") ?? []
  if (name === undefined) {
    return false
  }
  return name === singleRegionFunction || name === forwarderName(region)
}

/**
 * Whether a pool's LambdaConfig points at capture's function, someone else's,
 * or nothing. Capture's is told by the forwarder's name, so a pool stays
 * capture's even when the function or key was made again.
 */
export function poolTriggers(config: LambdaConfig, keyArn: string | undefined): PoolTriggers {
  const senders = [config.CustomEmailSender, config.CustomSMSSender]
  if (senders.every((sender) => isCaptureFunction(sender?.LambdaArn))) {
    return config.KMSKeyID === keyArn ? "captured" : "stale"
  }
  const someoneElses = senders.some(
    (sender) => sender?.LambdaArn !== undefined && !isCaptureFunction(sender.LambdaArn),
  )
  if (someoneElses || (config.KMSKeyID !== undefined && config.KMSKeyID !== keyArn)) {
    return "theirs"
  }
  return "none"
}

/** The LambdaConfig with both custom senders pointing at capture's function. */
export function withCapture(config: LambdaConfig, setup: CaptureSetup): LambdaConfig {
  const sender = { LambdaVersion: "V1_0", LambdaArn: setup.functionArn }
  return { ...config, CustomEmailSender: sender, CustomSMSSender: sender, KMSKeyID: setup.keyArn }
}

/** The LambdaConfig members capture sets. */
const captureMembers = ["CustomEmailSender", "CustomSMSSender", "KMSKeyID"]

/** The LambdaConfig without capture's custom senders and key. */
export function withoutCapture(config: LambdaConfig): LambdaConfig {
  const kept = Object.entries(config).filter(([member]) => !captureMembers.includes(member))
  return Object.fromEntries(kept)
}

/**
 * UpdateUserPool's input that changes only the pool's LambdaConfig.
 * UpdateUserPool resets every setting it isn't given, so every member of its
 * input that DescribeUserPool returned is written back as it was read.
 * `updateMembers` are the members of the release's UpdateUserPool input shape.
 * One exception: AdminCreateUserConfig's UnusedAccountValidityDays, which AWS
 * replaced with the password policy's TemporaryPasswordValidityDays, is left
 * out when the policy holds that: DescribeUserPool returns both, and an
 * UpdateUserPool given both is refused (from 1.0.1407 on, as AWS does).
 */
export function poolUpdate(
  pool: Record<string, unknown>,
  updateMembers: string[],
  lambdaConfig: LambdaConfig,
): Record<string, unknown> {
  const input: Record<string, unknown> = {}
  for (const member of updateMembers) {
    if (pool[member] !== undefined) {
      input[member] = pool[member]
    }
  }
  input.UserPoolId = pool.Id
  input.LambdaConfig = lambdaConfig
  if (hasTemporaryPasswordValidity(pool) && isRecord(input.AdminCreateUserConfig)) {
    const { UnusedAccountValidityDays, ...config } = input.AdminCreateUserConfig
    input.AdminCreateUserConfig = config
  }
  return input
}

/** Whether the pool's password policy sets TemporaryPasswordValidityDays. */
function hasTemporaryPasswordValidity(pool: Record<string, unknown>): boolean {
  const policies = isRecord(pool.Policies) ? pool.Policies : {}
  const passwordPolicy = isRecord(policies.PasswordPolicy) ? policies.PasswordPolicy : {}
  return passwordPolicy.TemporaryPasswordValidityDays !== undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Points every user pool in the region (call's, named by region) at the
 * region's capture function, unless it has a custom sender of its own, and
 * says how each one stands. A pool that can't be updated is listed with why;
 * the others are captured all the same.
 */
export async function capturePools(
  call: CallInstance,
  region: string,
  setup: CaptureSetup,
  updateMembers: string[],
): Promise<PoolCapture[]> {
  const pools: PoolCapture[] = []
  for (const id of await listPoolIds(call, region)) {
    // Read right before writing it back, so a change made meanwhile is less likely
    // to be undone: Cognito has no conditional update.
    const pool = await describePool(call, id)
    if (!pool) {
      continue
    }
    const config = (pool.LambdaConfig ?? {}) as LambdaConfig
    const standing = poolTriggers(config, setup.keyArn)
    const capture = { region, userPoolId: text(pool.Id), name: text(pool.Name) }
    if (standing === "theirs") {
      pools.push({ ...capture, captured: false, reason: "it has its own custom sender trigger" })
      continue
    }
    if (standing === "captured") {
      pools.push({ ...capture, captured: true })
      continue
    }
    try {
      const input = poolUpdate(pool, updateMembers, withCapture(config, setup))
      await call("cognitoidentityprovider", "UpdateUserPool", input)
      pools.push({ ...capture, captured: true })
    } catch (error) {
      const reason = `updating it failed: ${errorText(error)}`
      pools.push({ ...capture, captured: false, reason })
    }
  }
  return pools
}

/** What releasing a region's pools did: how many it released, and the ones it couldn't, each with why. */
export interface Release {
  released: number
  failures: string[]
}

/**
 * Removes capture's custom senders from every pool in the region that has
 * them, under any key. Each pool is released on its own.
 */
export async function releasePools(
  call: CallInstance,
  region: string,
  updateMembers: string[],
): Promise<Release> {
  const release: Release = { released: 0, failures: [] }
  for (const id of await listPoolIds(call, region)) {
    try {
      const pool = await describePool(call, id)
      const config = (pool?.LambdaConfig ?? {}) as LambdaConfig
      const standing = poolTriggers(config, config.KMSKeyID)
      if (pool && (standing === "captured" || standing === "stale")) {
        const input = poolUpdate(pool, updateMembers, withoutCapture(config))
        await call("cognitoidentityprovider", "UpdateUserPool", input)
        release.released += 1
      }
    } catch (error) {
      release.failures.push(`${id}: ${errorText(error)}`)
    }
  }
  return release
}

/**
 * Every user pool in a region the instance hasn't enabled, listed as not
 * captured: Cognito answers there, but SQS, KMS and Lambda don't (rule 15).
 */
export async function notEnabledPools(call: CallInstance, region: string): Promise<PoolCapture[]> {
  const reason = `${region} isn't enabled on this instance`
  const summaries = await listPools(call, region)
  return summaries.map((pool) => ({
    region,
    userPoolId: text(pool.Id),
    name: text(pool.Name),
    captured: false,
    reason,
  }))
}

/** The ID of every user pool in the region. */
async function listPoolIds(call: CallInstance, region: string): Promise<string[]> {
  const summaries = await listPools(call, region)
  return summaries.map((pool) => text(pool.Id))
}

/**
 * The summary of every user pool in the region: its ID and name. A pool's ID
 * starts with its region (`eu-west-1_…`); the emulator's ListUserPools lists
 * every region's pools in each region (1.0.1325), so only the region's own are
 * kept.
 */
async function listPools(call: CallInstance, region: string): Promise<Record<string, unknown>[]> {
  const summaries: Record<string, unknown>[] = []
  let token: string | undefined
  do {
    const page = await call("cognitoidentityprovider", "ListUserPools", {
      MaxResults: userPoolsPageSize,
      NextToken: token,
    })
    summaries.push(...((page.UserPools ?? []) as Record<string, unknown>[]))
    token = page.NextToken as string | undefined
  } while (token)
  return summaries.filter((pool) => text(pool.Id).startsWith(`${region}_`))
}

/** A user pool as DescribeUserPool returns it, or undefined when it was deleted meanwhile. */
async function describePool(
  call: CallInstance,
  id: string,
): Promise<Record<string, unknown> | undefined> {
  const described = await ignoreMissing(
    call("cognitoidentityprovider", "DescribeUserPool", { UserPoolId: id }),
  )
  return described ? object(described.UserPool) : undefined
}

/**
 * Deletes what capture created in the region and its role, found by their
 * names rather than remembered, so it works after a failed setup or an app
 * restart. A piece that's gone already counts as deleted.
 */
export async function tearDownCapture(call: CallInstance, region: string): Promise<void> {
  await tearDownRegion(call, region)
  await tearDownRole(call)
}

/** Deletes capture's one IAM role, which every region's forwarder used. */
export async function tearDownRole(call: CallInstance): Promise<void> {
  await ignoreMissing(
    call("iam", "DeleteRolePolicy", { RoleName: roleName, PolicyName: policyName }),
  )
  await ignoreMissing(call("iam", "DeleteRole", { RoleName: roleName }))
}

/**
 * Deletes what capture created in the region: its forwarder, its queue, and
 * its key (scheduled for deletion, the shortest wait KMS allows).
 */
export async function tearDownRegion(call: CallInstance, region: string): Promise<void> {
  for (const name of [forwarderName(region), singleRegionFunction]) {
    await ignoreMissing(call("lambda", "DeleteFunction", { FunctionName: name }))
  }
  const queueUrl = await findQueue(call)
  if (queueUrl) {
    await ignoreMissing(call("sqs", "DeleteQueue", { QueueUrl: queueUrl }))
  }
  const keyArn = await findKey(call)
  if (keyArn) {
    await ignoreMissing(call("kms", "DeleteAlias", { AliasName: keyAlias }))
    await ignoreMissing(
      call("kms", "ScheduleKeyDeletion", { KeyId: keyArn, PendingWindowInDays: keyDeletionDays }),
    )
  }
}

/** Capture's queue's URL, or undefined when it isn't there. */
async function findQueue(call: CallInstance): Promise<string | undefined> {
  const found = await ignoreMissing(call("sqs", "GetQueueUrl", { QueueName: captureName }))
  return found ? text(found.QueueUrl) : undefined
}

/** Capture's key's ARN, found by its alias, or undefined when it isn't there. */
async function findKey(call: CallInstance): Promise<string | undefined> {
  const found = await ignoreMissing(call("kms", "DescribeKey", { KeyId: keyAlias }))
  return found ? text(object(found.KeyMetadata).Arn) : undefined
}

/** How many times a code's decryption may fail for a passing reason before it's shown failed. */
const decryptAttempts = 3

/**
 * Takes the messages waiting on the queue, decrypting each code. Each message
 * is handled on its own: one that isn't a trigger event is shown as such and
 * deleted. One whose decryption failed for a passing reason (the instance
 * didn't answer) is left on the queue to try again, up to decryptAttempts.
 */
export async function receiveMessages(
  call: CallInstance,
  region: string,
  setup: CaptureSetup,
): Promise<InboxMessage[]> {
  const received = await call("sqs", "ReceiveMessage", {
    QueueUrl: setup.queueUrl,
    MaxNumberOfMessages: 10,
    WaitTimeSeconds: 1,
    MessageSystemAttributeNames: ["ApproximateReceiveCount"],
  })
  const messages: InboxMessage[] = []
  for (const sqsMessage of (received.Messages ?? []) as Record<string, unknown>[]) {
    const message = await toInboxMessage(call, region, sqsMessage)
    if (message === "retry") {
      continue
    }
    messages.push(message)
    // Kept even when deleting it fails: SQS then hands it out again, and the
    // inbox drops a message whose ID it holds already.
    await call("sqs", "DeleteMessage", {
      QueueUrl: setup.queueUrl,
      ReceiptHandle: sqsMessage.ReceiptHandle,
    }).catch(() => undefined)
  }
  return messages
}

/**
 * One queued trigger event as an inbox message, its code decrypted; or "retry"
 * when decrypting failed for a passing reason and attempts are left.
 */
async function toInboxMessage(
  call: CallInstance,
  region: string,
  sqsMessage: Record<string, unknown>,
): Promise<InboxMessage | "retry"> {
  const received = new Date().toISOString()
  const id = text(sqsMessage.MessageId)
  const event = parseEvent(text(sqsMessage.Body))
  if (!event) {
    const error = "the inbox queue held a message that isn't a Cognito trigger event"
    const empty = { userPoolId: "", userName: "", trigger: "", medium: "email" as const }
    return { id, received, region, ...empty, error }
  }
  const trigger = text(event.triggerSource)
  const request = object(event.request)
  const attributes = object(request.userAttributes) as Record<string, string>
  const medium = trigger.startsWith("CustomSMSSender") ? "sms" : "email"
  const message: InboxMessage = {
    id,
    received,
    region,
    userPoolId: text(event.userPoolId),
    userName: text(event.userName),
    trigger,
    medium,
    destination: medium === "sms" ? attributes.phone_number : attributes.email,
  }
  try {
    message.code = await decryptCode(call, text(request.code))
  } catch (error) {
    const receives = Number(object(sqsMessage.Attributes).ApproximateReceiveCount ?? 1)
    if (passing(error) && receives < decryptAttempts) {
      return "retry"
    }
    message.error = errorText(error)
  }
  return message
}

/** A queued message's trigger event, or undefined when its body isn't one. */
function parseEvent(body: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(body)
    return parsed !== null && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

/** The codes KMS and the emulator answer with when a call may work if tried again. */
const passingCodes = [
  "ThrottlingException",
  "Throttling",
  "TooManyRequestsException",
  "RequestThrottled",
  "ServiceUnavailable",
  "InternalFailure",
  "KMSInternalException",
  "DependencyTimeoutException",
]

/**
 * Whether an error may pass on its own: the instance didn't answer, or it
 * answered that it's busy or failed inside. Any other answer, such as KMS
 * refusing the ciphertext or the key, won't change when asked again.
 */
function passing(error: unknown): boolean {
  if (!(error instanceof EngineError)) {
    return false
  }
  return error.kind === "unavailable" || passingCodes.some((code) => error.code === code)
}

/** Unwraps the code's data key with KMS, then decrypts the code with it. */
async function decryptCode(call: CallInstance, encoded: string): Promise<string> {
  const message = readEncryptedMessage(Buffer.from(encoded, "base64"))
  const dataKey = message.dataKeys.find((key) => key.providerId === "aws-kms")
  if (!dataKey) {
    throw new EngineError("invalid", "the encrypted code has no data key KMS can unwrap")
  }
  const unwrapped = await call("kms", "Decrypt", {
    CiphertextBlob: dataKey.ciphertext.toString("base64"),
    KeyId: dataKey.providerInfo,
    EncryptionContext: message.context,
  })
  return decryptMessage(message, Buffer.from(text(unwrapped.Plaintext), "base64"))
}

/**
 * Whether an error is the instance's error with this code. A protocol may name
 * an error by its wire code (IAM's NoSuchEntity) or its shape (NoSuchEntityException).
 */
function hasCode(error: unknown, code: string): boolean {
  if (!(error instanceof EngineError) || error.code === undefined) {
    return false
  }
  return error.code === code || error.code === `${code}Exception`
}

/** The codes the instance answers with when something capture made isn't there. */
const missingCodes = [
  "ResourceNotFoundException",
  "NoSuchEntity",
  "NotFoundException",
  "QueueDoesNotExist",
  "AWS.SimpleQueueService.NonExistentQueue",
]

/** Whether an error says something capture made isn't on the instance (any more). */
export function isMissing(error: unknown): boolean {
  if (!(error instanceof EngineError)) {
    return false
  }
  return error.kind === "notFound" || missingCodes.some((code) => hasCode(error, code))
}

/** A call's output, or undefined when what it names isn't there; any other error is thrown. */
async function ignoreMissing(
  output: Promise<Record<string, unknown>>,
): Promise<Record<string, unknown> | undefined> {
  try {
    return await output
  } catch (error) {
    if (isMissing(error)) {
      return undefined
    }
    throw error
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {}
}

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}
