// The inbox: decrypting a code as Cognito encrypts it, the forwarder's zip,
// the pool update that changes only the custom senders, and, against the real
// emulator, capture end to end: a sign-up's code reaches the inbox and confirms
// the user, every other pool setting survives, a pool's own custom sender is
// left alone, and switching capture off removes it (ontology rule 15).

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { after, before, describe, test } from "node:test"
import { crc32 } from "node:zlib"

import { regionFor } from "../src/calls/regions.ts"
import { EngineError } from "../src/errors.ts"
import {
  type CaptureSetup,
  capturePools,
  enabledRegions,
  forwarderName,
  inAnyRegion,
  poolTriggers,
  poolUpdate,
  receiveMessages,
  tearDownCapture,
  withCapture,
  withoutCapture,
} from "../src/inbox/capture.ts"
import { decryptMessage, readEncryptedMessage } from "../src/inbox/encryption-sdk.ts"
import { captureRegions, enabledAmong, Inbox, type InboxInstance } from "../src/inbox/inbox.ts"
import { zipOneFile } from "../src/inbox/zip.ts"
import { captureName } from "../src/protocol.ts"
import { waitUntil } from "./fixtures/helpers.ts"
import {
  type RealEmulator,
  skipWithoutEmulator,
  startRealEmulator,
} from "./fixtures/real-emulator.ts"

const fixture = JSON.parse(
  readFileSync(new URL("testdata/inbox/custom-email-sender.json", import.meta.url), "utf8"),
) as { ciphertext: string; dataKey: string; keyArn: string; code: string }

const ciphertext = () => Buffer.from(fixture.ciphertext, "base64")
const dataKey = () => Buffer.from(fixture.dataKey, "base64")

function isInvalid(error: unknown): boolean {
  return error instanceof EngineError && error.kind === "invalid"
}

describe("an encrypted code", () => {
  test("decrypts to the code Cognito sent, leading zero and all", () => {
    const message = readEncryptedMessage(ciphertext())
    assert.deepEqual(
      message.dataKeys.map((key) => [key.providerId, key.providerInfo]),
      [["aws-kms", fixture.keyArn]],
    )
    assert.equal(decryptMessage(message, dataKey()), fixture.code)
  })

  test("is refused when a byte of its body changed", () => {
    const bytes = ciphertext()
    // Inside the final frame's content, before its 16-byte tag.
    bytes[bytes.length - 18] ^= 0x01
    assert.throws(() => decryptMessage(readEncryptedMessage(bytes), dataKey()), isInvalid)
  })

  test("is refused under the wrong data key", () => {
    const wrongKey = Buffer.alloc(32, 7)
    assert.throws(() => decryptMessage(readEncryptedMessage(ciphertext()), wrongKey), isInvalid)
  })

  test("is refused in an algorithm suite it doesn't read", () => {
    const bytes = ciphertext()
    // 0x0578: the same suite with an ECDSA signature.
    bytes.writeUInt16BE(0x0578, 1)
    assert.throws(() => readEncryptedMessage(bytes), isInvalid)
  })

  test("is refused when it ends early", () => {
    const bytes = ciphertext().subarray(0, 60)
    assert.throws(() => readEncryptedMessage(bytes), isInvalid)
  })
})

describe("the forwarder's zip", () => {
  test("holds one stored file, its checksum and offsets consistent", () => {
    const text = "def handler(event, context):\n    pass\n"
    const zip = zipOneFile("forwarder.py", text)
    const nameLength = zip.readUInt16LE(26)
    assert.equal(zip.readUInt32LE(0), 0x04034b50)
    assert.equal(zip.subarray(30, 30 + nameLength).toString(), "forwarder.py")
    const data = zip.subarray(30 + nameLength, 30 + nameLength + zip.readUInt32LE(18))
    assert.equal(data.toString(), text)
    assert.equal(zip.readUInt32LE(14), crc32(Buffer.from(text)))
    const end = zip.subarray(zip.length - 22)
    assert.equal(end.readUInt32LE(0), 0x06054b50)
    const centralOffset = end.readUInt32LE(16)
    assert.equal(zip.readUInt32LE(centralOffset), 0x02014b50)
    assert.equal(zip.readUInt32LE(centralOffset + 16), crc32(Buffer.from(text)))
  })
})

const setup: CaptureSetup = {
  keyArn: "arn:aws:kms:us-east-1:000000000000:key/ours",
  queueUrl: "https://127.0.0.1:9297/000000000000/aws-emulator-ui-inbox",
  functionArn: `arn:aws:lambda:us-east-1:000000000000:function:${captureName}-forwarder`,
}

describe("a pool's triggers", () => {
  const preSignUp = "arn:aws:lambda:us-east-1:000000000000:function:their-pre-sign-up"

  test("are captured once both senders and the key are capture's", () => {
    assert.equal(poolTriggers({}, setup.keyArn), "none")
    const captured = withCapture({ PreSignUp: preSignUp }, setup)
    assert.equal(poolTriggers(captured, setup.keyArn), "captured")
  })

  test("stay capture's, though stale, when capture's key was made again", () => {
    const captured = withCapture({}, setup)
    const newKey = "arn:aws:kms:us-east-1:000000000000:key/made-again"
    assert.equal(poolTriggers(captured, newKey), "stale")
  })

  test("are capture's only for its forwarder's exact names, not a lookalike", () => {
    const lambda = "arn:aws:lambda:eu-west-1:000000000000:function:"
    const both = (name: string) => {
      const sender = { LambdaVersion: "V1_0", LambdaArn: `${lambda}${name}` }
      return { CustomEmailSender: sender, CustomSMSSender: sender, KMSKeyID: setup.keyArn }
    }
    assert.equal(poolTriggers(both(forwarderName("eu-west-1")), setup.keyArn), "captured")
    assert.equal(poolTriggers(both(`${captureName}-forwarder-mine`), setup.keyArn), "theirs")
  })

  test("are someone else's when a sender or the key isn't capture's", () => {
    const sender = { LambdaVersion: "V1_0", LambdaArn: "arn:aws:lambda:::function:theirs" }
    assert.equal(poolTriggers({ CustomSMSSender: sender }, setup.keyArn), "theirs")
    assert.equal(poolTriggers({ KMSKeyID: "arn:aws:kms:::key/theirs" }, setup.keyArn), "theirs")
  })

  test("keep every other trigger when capture is added and removed", () => {
    const captured = withCapture({ PreSignUp: preSignUp }, setup)
    assert.equal(captured.PreSignUp, preSignUp)
    assert.deepEqual(captured.CustomEmailSender, {
      LambdaVersion: "V1_0",
      LambdaArn: setup.functionArn,
    })
    assert.deepEqual(withoutCapture(captured), { PreSignUp: preSignUp })
  })

  test("are written back with every setting UpdateUserPool takes, as it was read", () => {
    const pool = {
      Id: "us-east-1_abc",
      Name: "people",
      Arn: "arn:aws:cognito-idp:us-east-1:000000000000:userpool/us-east-1_abc",
      Policies: { PasswordPolicy: { MinimumLength: 12 } },
      AutoVerifiedAttributes: ["email"],
      LambdaConfig: { PreSignUp: preSignUp },
    }
    const members = [
      "UserPoolId",
      "Policies",
      "AutoVerifiedAttributes",
      "LambdaConfig",
      "MfaConfiguration",
    ]
    const lambdaConfig = withCapture(pool.LambdaConfig, setup)
    assert.deepEqual(poolUpdate(pool, members, lambdaConfig), {
      UserPoolId: "us-east-1_abc",
      Policies: { PasswordPolicy: { MinimumLength: 12 } },
      AutoVerifiedAttributes: ["email"],
      LambdaConfig: lambdaConfig,
    })
  })

  test("leave out UnusedAccountValidityDays when the password policy holds its value", () => {
    // DescribeUserPool returns both; an UpdateUserPool given both is refused
    // ("Please use TemporaryPasswordValidityDays in PasswordPolicy instead").
    const pool = {
      Id: "us-east-1_abc",
      Policies: { PasswordPolicy: { MinimumLength: 12, TemporaryPasswordValidityDays: 7 } },
      AdminCreateUserConfig: { AllowAdminCreateUserOnly: true, UnusedAccountValidityDays: 7 },
    }
    const members = ["UserPoolId", "Policies", "AdminCreateUserConfig", "LambdaConfig"]
    assert.deepEqual(poolUpdate(pool, members, {}), {
      UserPoolId: "us-east-1_abc",
      Policies: { PasswordPolicy: { MinimumLength: 12, TemporaryPasswordValidityDays: 7 } },
      AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
      LambdaConfig: {},
    })
    assert.equal(pool.AdminCreateUserConfig.UnusedAccountValidityDays, 7, "the pool read is kept")
  })

  test("keep UnusedAccountValidityDays when nothing else holds its value", () => {
    const pool = {
      Id: "us-east-1_abc",
      AdminCreateUserConfig: { AllowAdminCreateUserOnly: true, UnusedAccountValidityDays: 7 },
    }
    const members = ["UserPoolId", "AdminCreateUserConfig", "LambdaConfig"]
    assert.deepEqual(poolUpdate(pool, members, {}).AdminCreateUserConfig, {
      AllowAdminCreateUserOnly: true,
      UnusedAccountValidityDays: 7,
    })
  })
})

/** A call to a stand-in instance: "service.Operation" and its input. */
interface RecordedCall {
  name: string
  input: Record<string, unknown>
}

/**
 * A stand-in instance that answers capture's setup and any handler given,
 * recording every call. A handler may throw, as the instance would.
 */
function standIn(
  handlers: Record<string, (input: Record<string, unknown>) => unknown> = {},
  region = "us-east-1",
) {
  const calls: RecordedCall[] = []
  const answers: Record<string, (input: Record<string, unknown>) => unknown> = {
    "kms.DescribeKey": () => ({ KeyMetadata: { Arn: setup.keyArn, KeyId: "ours" } }),
    "sqs.CreateQueue": () => ({ QueueUrl: setup.queueUrl }),
    "sqs.GetQueueUrl": () => ({ QueueUrl: setup.queueUrl }),
    "sqs.GetQueueAttributes": () => ({ Attributes: { QueueArn: "arn:aws:sqs:::inbox" } }),
    "iam.GetRole": () => ({ Role: { Arn: "arn:aws:iam:::role/inbox" } }),
    "lambda.GetFunction": () => ({ Configuration: { FunctionArn: setup.functionArn } }),
    "lambda.GetFunctionConfiguration": () => ({ State: "Active" }),
    // One pool, captured already, so the loop gets past waiting and has nothing to update.
    "cognitoidentityprovider.ListUserPools": () => ({ UserPools: [{ Id: `${region}_abc` }] }),
    "cognitoidentityprovider.DescribeUserPool": () => ({
      UserPool: { Id: `${region}_abc`, Name: "people", LambdaConfig: withCapture({}, setup) },
    }),
    "sqs.ReceiveMessage": () => ({ Messages: [] }),
    ...handlers,
  }
  const call = async (service: string, operation: string, input?: unknown) => {
    const name = `${service}.${operation}`
    calls.push({ name, input: (input ?? {}) as Record<string, unknown> })
    return ((await answers[name]?.((input ?? {}) as Record<string, unknown>)) ?? {}) as Record<
      string,
      unknown
    >
  }
  const instance: InboxInstance = {
    ownership: "external",
    regions: ["us-east-1"],
    enabledRegions: async () => ["us-east-1"],
    callIn: () => call,
    updateMembers: async () => ["UserPoolId", "LambdaConfig", "Policies"],
  }
  return { calls, call, instance }
}

/** A trigger event as the forwarder puts it on the queue, carrying the fixture's code. */
function queued(id: string, receives = 1, body?: string) {
  const event = {
    triggerSource: "CustomEmailSender_SignUp",
    userPoolId: "us-east-1_abc",
    userName: "alice",
    request: { code: fixture.ciphertext, userAttributes: { email: "alice@example.com" } },
  }
  return {
    MessageId: id,
    ReceiptHandle: `handle-${id}`,
    Body: body ?? JSON.stringify(event),
    Attributes: { ApproximateReceiveCount: String(receives) },
  }
}

const unwrapped = () => ({ Plaintext: fixture.dataKey })
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("capture against a stand-in instance", () => {
  test("one pool UpdateUserPool refuses doesn't keep the others from being captured", async () => {
    const pools = [
      { Id: "us-east-1_bad", Name: "bad" },
      { Id: "us-east-1_good", Name: "good" },
    ]
    const { call, calls } = standIn({
      "cognitoidentityprovider.ListUserPools": () => ({ UserPools: pools }),
      "cognitoidentityprovider.DescribeUserPool": (input) => ({
        UserPool: pools.find((pool) => pool.Id === input.UserPoolId),
      }),
      "cognitoidentityprovider.UpdateUserPool": (input) => {
        if (input.UserPoolId === "us-east-1_bad") {
          throw new EngineError("instance", "that setting can't be written", "InvalidParameter")
        }
        return {}
      },
    })
    const captured = await capturePools(call, "us-east-1", setup, ["UserPoolId", "LambdaConfig"])
    assert.deepEqual(
      captured.map((pool) => [pool.name, pool.captured]),
      [
        ["bad", false],
        ["good", true],
      ],
    )
    assert.match(captured[0].reason ?? "", /that setting can't be written/)
    const updates = calls.filter((c) => c.name === "cognitoidentityprovider.UpdateUserPool")
    assert.equal(updates.length, 2)
  })

  test("a queued message that isn't a trigger event is shown and deleted; the others still come", async () => {
    const { call, calls } = standIn({
      "sqs.ReceiveMessage": () => ({ Messages: [queued("junk", 1, "hello"), queued("code")] }),
      "kms.Decrypt": unwrapped,
    })
    const messages = await receiveMessages(call, "us-east-1", setup)
    assert.deepEqual(
      messages.map((m) => [m.id, m.code, m.error === undefined]),
      [
        ["junk", undefined, false],
        ["code", fixture.code, true],
      ],
    )
    const deleted = calls.filter((c) => c.name === "sqs.DeleteMessage").map((c) => c.input)
    assert.deepEqual(
      deleted.map((input) => input.ReceiptHandle),
      ["handle-junk", "handle-code"],
    )
  })

  test("a code KMS couldn't unwrap for now stays queued, until its last try shows the error", async () => {
    const unanswered = () => {
      throw new EngineError("unavailable", "the instance didn't answer")
    }
    const first = standIn({
      "sqs.ReceiveMessage": () => ({ Messages: [queued("code", 1)] }),
      "kms.Decrypt": unanswered,
    })
    assert.deepEqual(await receiveMessages(first.call, "us-east-1", setup), [])
    assert.equal(first.calls.filter((c) => c.name === "sqs.DeleteMessage").length, 0)

    const last = standIn({
      "sqs.ReceiveMessage": () => ({ Messages: [queued("code", 3)] }),
      "kms.Decrypt": unanswered,
    })
    const [message] = await receiveMessages(last.call, "us-east-1", setup)
    assert.match(message.error ?? "", /didn't answer/)
    assert.equal(last.calls.filter((c) => c.name === "sqs.DeleteMessage").length, 1)
  })

  test("teardown gets past what's gone already, and deletes the rest", async () => {
    const { call, calls } = standIn({
      "lambda.DeleteFunction": () => {
        throw new EngineError("notFound", "no such function", "ResourceNotFoundException")
      },
      "iam.DeleteRolePolicy": () => {
        throw new EngineError("instance", "no such role", "NoSuchEntity")
      },
    })
    await tearDownCapture(call, "us-east-1")
    const names = calls.map((c) => c.name)
    for (const name of ["iam.DeleteRole", "sqs.DeleteQueue", "kms.ScheduleKeyDeletion"]) {
      assert.ok(names.includes(name), `${name} wasn't called: ${names.join(", ")}`)
    }
  })

  test("switched off with no loop running, as after an app restart, it still tears down", async () => {
    const { instance, calls } = standIn()
    const status = await new Inbox().capture("4566", instance, false)
    assert.equal(status.state, "off")
    assert.ok(calls.some((c) => c.name === "lambda.DeleteFunction"))
    assert.ok(calls.some((c) => c.name === "kms.ScheduleKeyDeletion"))
  })

  test("a message whose delete fails is still kept, and only once when SQS hands it out again", async () => {
    const { instance } = standIn({
      "sqs.ReceiveMessage": () => ({ Messages: [queued("code")] }),
      "sqs.DeleteMessage": () => {
        throw new EngineError("unavailable", "connection reset")
      },
      "kms.Decrypt": unwrapped,
    })
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", instance, true)
    await waitUntil(() => inbox.list("4566", "external").messages.length > 0)
    await sleep(100)
    const { messages } = inbox.list("4566", "external")
    inbox.shutdown()
    assert.deepEqual(
      messages.map((m) => [m.id, m.code]),
      [["code", fixture.code]],
    )
  })

  test("a code KMS refuses is shown failed at once; one KMS throttled is tried again", async () => {
    const refused = standIn({
      "sqs.ReceiveMessage": () => ({ Messages: [queued("code", 1)] }),
      "kms.Decrypt": () => {
        throw new EngineError("instance", "bad ciphertext", "InvalidCiphertextException")
      },
    })
    const [message] = await receiveMessages(refused.call, "us-east-1", setup)
    assert.match(message.error ?? "", /bad ciphertext/)

    const throttled = standIn({
      "sqs.ReceiveMessage": () => ({ Messages: [queued("code", 1)] }),
      "kms.Decrypt": () => {
        throw new EngineError("instance", "slow down", "ThrottlingException")
      },
    })
    assert.deepEqual(await receiveMessages(throttled.call, "us-east-1", setup), [])
  })

  test("a pool deleted mid-scan is skipped; each pool is read right before it's updated", async () => {
    const { call, calls } = standIn({
      "cognitoidentityprovider.ListUserPools": () => ({
        UserPools: [{ Id: "us-east-1_gone" }, { Id: "us-east-1_a" }, { Id: "us-east-1_b" }],
      }),
      "cognitoidentityprovider.DescribeUserPool": (input) => {
        if (input.UserPoolId === "us-east-1_gone") {
          throw new EngineError("instance", "no such pool", "ResourceNotFoundException")
        }
        return { UserPool: { Id: input.UserPoolId, Name: input.UserPoolId } }
      },
    })
    const pools = await capturePools(call, "us-east-1", setup, ["UserPoolId", "LambdaConfig"])
    assert.deepEqual(
      pools.map((pool) => pool.userPoolId),
      ["us-east-1_a", "us-east-1_b"],
    )
    const order = calls
      .filter(
        (c) =>
          c.name.startsWith("cognitoidentityprovider.") && c.input.UserPoolId !== "us-east-1_gone",
      )
      .map((c) => `${c.name.split(".")[1]} ${c.input.UserPoolId ?? ""}`.trim())
    assert.deepEqual(order, [
      "ListUserPools",
      "DescribeUserPool us-east-1_a",
      "UpdateUserPool us-east-1_a",
      "DescribeUserPool us-east-1_b",
      "UpdateUserPool us-east-1_b",
    ])
  })

  test("a pool scan that fails keeps the setup, rather than setting capture up again", async () => {
    const failing = standIn()
    failing.instance.updateMembers = async () => {
      throw new EngineError("notFound", "no UpdateUserPool in this model")
    }
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", failing.instance, true)
    await sleep(250)
    const status = inbox.list("4566", "external").capture
    inbox.shutdown()
    assert.equal(status.state, "failed")
    assert.equal(failing.calls.filter((c) => c.name === "kms.DescribeKey").length, 1)
  })

  test("capture an earlier run left on an external instance resumes; one never set up stays off", async () => {
    const leftOn = standIn()
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.resume("4566", leftOn.instance)
    assert.notEqual(inbox.list("4566", "external").capture.state, "off")
    inbox.shutdown()

    const never = standIn({
      "lambda.GetFunction": () => {
        throw new EngineError("notFound", "no such function", "ResourceNotFoundException")
      },
    })
    const fresh = new Inbox({ tickMs: 20 })
    await fresh.resume("4567", never.instance)
    assert.equal(fresh.list("4567", "external").capture.state, "off")
  })

  test("switched off, it never resumes on its own, even though its forwarder is still there", async () => {
    const { instance } = standIn({
      // Teardown leaves the forwarder: its delete is refused.
      "lambda.DeleteFunction": () => {
        throw new EngineError("instance", "refused", "AccessDeniedException")
      },
    })
    const inbox = new Inbox({ tickMs: 20 })
    await assert.rejects(inbox.capture("4566", instance, false), /didn't finish/)
    await inbox.resume("4566", instance)
    // Still off, and still saying what's left: a resumed loop would have cleared that.
    const { capture } = inbox.list("4566", "external")
    assert.equal(capture.state, "off")
    assert.match(capture.error ?? "", /didn't finish/)
  })

  test("a switch-off one pool refuses still releases the others and tears down, and says what's left", async () => {
    const pools = ["us-east-1_refuses", "us-east-1_releases"]
    const { instance, calls } = standIn({
      "cognitoidentityprovider.ListUserPools": () => ({ UserPools: pools.map((Id) => ({ Id })) }),
      "cognitoidentityprovider.DescribeUserPool": (input) => ({
        UserPool: { Id: input.UserPoolId, LambdaConfig: withCapture({}, setup) },
      }),
      "cognitoidentityprovider.UpdateUserPool": (input) => {
        if (input.UserPoolId === "us-east-1_refuses") {
          throw new EngineError("instance", "can't write that pool", "InvalidParameterException")
        }
        return {}
      },
    })
    const inbox = new Inbox({ tickMs: 20 })
    await assert.rejects(inbox.capture("4566", instance, false), /refuses: can't write that pool/)
    const released = calls.filter((c) => c.name === "cognitoidentityprovider.UpdateUserPool")
    assert.deepEqual(
      released.map((c) => c.input.UserPoolId),
      ["us-east-1_refuses", "us-east-1_releases"],
    )
    assert.ok(calls.some((c) => c.name === "kms.ScheduleKeyDeletion"))
    const status = inbox.list("4566", "external").capture
    assert.equal(status.state, "off")
    assert.match(status.error ?? "", /refuses/)
  })

  test("switched off while its forwarder is still Pending, it gives up at once", async () => {
    const { instance } = standIn({
      "lambda.GetFunction": () => {
        throw new EngineError("notFound", "no such function", "ResourceNotFoundException")
      },
      "lambda.CreateFunction": () => ({ FunctionArn: setup.functionArn }),
      "lambda.GetFunctionConfiguration": () => ({ State: "Pending" }),
    })
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", instance, true)
    await sleep(100)
    const started = Date.now()
    await inbox.capture("4566", instance, false)
    assert.ok(Date.now() - started < 3_000, `switching off took ${Date.now() - started} ms`)
  })

  test("with no user pool, it waits, setting nothing up and making no write call", async () => {
    const { instance, calls } = standIn({
      "cognitoidentityprovider.ListUserPools": () => ({ UserPools: [] }),
    })
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", instance, true)
    await sleep(150)
    const status = inbox.list("4566", "external").capture
    inbox.shutdown()
    assert.equal(status.state, "waiting")
    const names = new Set(calls.map((c) => c.name))
    assert.deepEqual([...names], ["cognitoidentityprovider.ListUserPools"])
  })

  test("failing again and again, it backs off instead of retrying every tick", async () => {
    const { instance, calls } = standIn({
      "kms.DescribeKey": () => {
        throw new EngineError("unavailable", "the instance didn't answer")
      },
    })
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", instance, true)
    await sleep(400)
    inbox.shutdown()
    // Every 20 ms would be about 20 tries; doubling waits 20, 40, 80, 160 ms: about 5.
    const tries = calls.filter((c) => c.name === "kms.DescribeKey").length
    assert.ok(tries <= 6, `${tries} tries in 400 ms`)
    assert.equal(inbox.list("4566", "external").capture.state, "off")
  })

  test("a failure that isn't something missing keeps the setup, rather than redoing it", async () => {
    const { instance, calls } = standIn({
      "sqs.ReceiveMessage": () => {
        throw new EngineError("instance", "throttled", "RequestThrottled")
      },
    })
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", instance, true)
    await sleep(300)
    const status = inbox.list("4566", "external").capture
    inbox.shutdown()
    assert.equal(status.state, "failed")
    assert.equal(calls.filter((c) => c.name === "kms.DescribeKey").length, 1)
    assert.ok(calls.filter((c) => c.name === "sqs.ReceiveMessage").length > 1)
  })

  /** An instance whose regions are each a stand-in of their own, by region. */
  function regional(byRegion: Record<string, ReturnType<typeof standIn>>): InboxInstance {
    return {
      ownership: "external",
      regions: Object.keys(byRegion),
      enabledRegions: async () => Object.keys(byRegion),
      callIn: (region) => byRegion[region].call,
      updateMembers: async () => ["UserPoolId", "LambdaConfig"],
    }
  }

  const noPools = () =>
    standIn({ "cognitoidentityprovider.ListUserPools": () => ({ UserPools: [] }) })
  const writes = (calls: RecordedCall[]) =>
    calls.filter((c) => !/\.(List|Get|Describe|Receive)/.test(c.name))

  test("follows each pool's region: sets up only where a pool is, and names its region", async () => {
    const east = noPools()
    const west = standIn(
      {
        "sqs.ReceiveMessage": () => ({ Messages: [queued("w1")] }),
        "kms.Decrypt": unwrapped,
      },
      "eu-west-1",
    )
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", regional({ "us-east-1": east, "eu-west-1": west }), true)
    await waitUntil(() => inbox.list("4566", "external").messages.length > 0, 2_000)
    const { capture, messages } = inbox.list("4566", "external")
    inbox.shutdown()
    assert.deepEqual(writes(east.calls), [], "capture wrote in a region with no user pool")
    assert.ok(
      west.calls.some((c) => c.name === "kms.DescribeKey"),
      "no setup in eu-west-1",
    )
    assert.deepEqual(
      capture.pools.map((pool) => [pool.region, pool.userPoolId]),
      [["eu-west-1", "eu-west-1_abc"]],
    )
    assert.equal(messages[0].region, "eu-west-1")
    assert.equal(capture.state, "on")
  })

  test("takes only a region's own pools, though the emulator lists every region's in each", async () => {
    // 1.0.1325's ListUserPools answers the same in every region.
    const everyRegion = () => ({
      UserPools: [{ Id: "eu-west-1_west" }, { Id: "us-east-1_abc" }],
    })
    const east = standIn({ "cognitoidentityprovider.ListUserPools": everyRegion })
    const south = standIn({ "cognitoidentityprovider.ListUserPools": everyRegion }, "af-south-1")
    const instance = regional({ "us-east-1": east, "af-south-1": south })
    instance.enabledRegions = async () => ["us-east-1"]
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", instance, true)
    await waitUntil(() => inbox.list("4566", "external").capture.state === "on", 2_000)
    const { capture } = inbox.list("4566", "external")
    inbox.shutdown()
    assert.deepEqual(
      capture.pools.map((pool) => [pool.region, pool.userPoolId]),
      [["us-east-1", "us-east-1_abc"]],
    )
    const described = east.calls.filter(
      (c) => c.name === "cognitoidentityprovider.DescribeUserPool",
    )
    assert.ok(described.every((c) => c.input.UserPoolId === "us-east-1_abc"))
  })

  test("a region that fails doesn't keep another region's codes waiting", async () => {
    const failing = standIn({
      "sqs.ReceiveMessage": () => {
        throw new EngineError("instance", "throttled", "RequestThrottled")
      },
    })
    const working = standIn(
      {
        "sqs.ReceiveMessage": () => ({ Messages: [queued("ok")] }),
        "kms.Decrypt": unwrapped,
      },
      "eu-west-1",
    )
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", regional({ "us-east-1": failing, "eu-west-1": working }), true)
    await waitUntil(() => inbox.list("4566", "external").messages.length > 0, 2_000)
    await sleep(60)
    const { capture, messages } = inbox.list("4566", "external")
    inbox.shutdown()
    assert.equal(messages[0].region, "eu-west-1")
    // Capture is on where it works, and says where it fails.
    assert.equal(capture.state, "on")
    assert.match(capture.error ?? "", /^us-east-1: throttled/)
  })

  test("switched off, it releases and tears down in every region, and deletes the role once", async () => {
    const east = standIn()
    const west = standIn({}, "eu-west-1")
    const instance = regional({ "us-east-1": east, "eu-west-1": west })
    await new Inbox({ tickMs: 20 }).capture("4566", instance, false)
    for (const region of [east, west]) {
      const names = region.calls.map((c) => c.name)
      assert.ok(names.includes("lambda.DeleteFunction"))
      assert.ok(names.includes("kms.ScheduleKeyDeletion"))
      assert.ok(names.includes("cognitoidentityprovider.ListUserPools"))
    }
    const roleDeletes = [...east.calls, ...west.calls].filter((c) => c.name === "iam.DeleteRole")
    assert.equal(roleDeletes.length, 1)
  })

  test("a fresh instance's first pool is set up on the next tick, not the next pool scan", async () => {
    let looks = 0
    const { instance, calls } = standIn({
      "cognitoidentityprovider.ListUserPools": () => {
        looks += 1
        return { UserPools: looks === 1 ? [] : [{ Id: "us-east-1_abc" }] }
      },
    })
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", instance, true)
    await waitUntil(() => calls.some((c) => c.name === "kms.DescribeKey"), 2_000)
    inbox.shutdown()
    const beforeSetup = calls.slice(
      0,
      calls.findIndex((c) => c.name === "kms.DescribeKey"),
    )
    const scans = beforeSetup.filter((c) => c.name === "cognitoidentityprovider.ListUserPools")
    assert.equal(scans.length, 2)
  })

  test("a failing region backs off on its own; the others keep their pace", async () => {
    const failing = standIn({
      "sqs.ReceiveMessage": () => {
        throw new EngineError("instance", "throttled", "RequestThrottled")
      },
    })
    const working = standIn({}, "eu-west-1")
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", regional({ "us-east-1": failing, "eu-west-1": working }), true)
    await sleep(400)
    inbox.shutdown()
    const receives = (calls: RecordedCall[]) =>
      calls.filter((c) => c.name === "sqs.ReceiveMessage").length
    assert.ok(
      receives(failing.calls) <= 6,
      `${receives(failing.calls)} tries in the failing region`,
    )
    assert.ok(receives(working.calls) >= 10, `${receives(working.calls)} looks in the working one`)
  })

  /** A stand-in whose Account service lists these regions as enabled, two to a page. */
  function enabling(enabled: string[]) {
    return standIn({
      "account.ListRegions": (input) => {
        const start = Number(input.NextToken ?? 0)
        const page = enabled.slice(start, start + 2).map((name) => ({ RegionName: name }))
        const more = start + 2 < enabled.length
        return { Regions: page, NextToken: more ? String(start + 2) : undefined }
      },
    })
  }

  test("looks in the run folder's region too, when the app doesn't offer it", () => {
    assert.deepEqual(captureRegions(["eu-west-1", "us-east-1"], "us-east-1"), [
      "eu-west-1",
      "us-east-1",
    ])
    assert.deepEqual(captureRegions(["us-east-1"], "us-gov-west-1"), ["us-east-1", "us-gov-west-1"])
    assert.deepEqual(captureRegions(["us-east-1"], undefined), ["us-east-1"])
    assert.deepEqual(captureRegions(["us-east-1"], "not a region"), ["us-east-1"])
  })

  test("the enabled regions are those Account lists as enabled, from every page", async () => {
    const { call, calls } = enabling(["ap-south-1", "eu-west-1", "us-east-1"])
    const offered = ["af-south-1", "ap-south-1", "eu-west-1", "me-south-1", "us-east-1"]
    assert.deepEqual(await enabledAmong(offered, call), ["ap-south-1", "eu-west-1", "us-east-1"])
    const asked = calls.filter((c) => c.name === "account.ListRegions")
    assert.deepEqual(asked[0].input.RegionOptStatusContains, ["ENABLED", "ENABLED_BY_DEFAULT"])
    assert.equal(asked.length, 2)
  })

  test("a release whose Account service can't say has every region enabled; other failures throw", async () => {
    const offered = ["af-south-1", "us-east-1"]
    const failingWith = (error: EngineError) =>
      standIn({
        "account.ListRegions": () => {
          throw error
        },
      }).call
    const stub = new EngineError("unsupported", "not implemented")
    assert.deepEqual(await enabledAmong(offered, failingWith(stub)), offered)
    const unknown = new EngineError("notFound", "no operation ListRegions")
    assert.deepEqual(await enabledAmong(offered, failingWith(unknown)), offered)
    const busy = new EngineError("instance", "throttled", "ThrottlingException")
    await assert.rejects(enabledAmong(offered, failingWith(busy)), /throttled/)
  })

  test("lists a region's pools as not captured while it isn't enabled, and writes nothing there", async () => {
    const east = standIn()
    const south = standIn({
      "cognitoidentityprovider.ListUserPools": () => ({
        UserPools: [{ Id: "af-south-1_abc", Name: "southern" }],
      }),
    })
    const instance = regional({ "us-east-1": east, "af-south-1": south })
    instance.enabledRegions = async () => ["us-east-1"]
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", instance, true)
    await waitUntil(() => inbox.list("4566", "external").capture.pools.length === 2, 2_000)
    const { capture } = inbox.list("4566", "external")
    inbox.shutdown()
    const southern = capture.pools.find((pool) => pool.region === "af-south-1")
    assert.equal(southern?.captured, false)
    assert.equal(southern?.reason, "af-south-1 isn't enabled on this instance")
    assert.deepEqual(writes(south.calls), [], "capture wrote in a region that isn't enabled")
    assert.equal(capture.state, "on")
  })

  test("a failed look at the enabled regions keeps the last answer, and capture on", async () => {
    let looks = 0
    const { instance, calls } = standIn()
    instance.enabledRegions = async () => {
      looks += 1
      if (looks > 1) {
        throw new EngineError("instance", "busy", "ThrottlingException")
      }
      return ["us-east-1"]
    }
    const inbox = new Inbox({ tickMs: 20 })
    await inbox.capture("4566", instance, true)
    await waitUntil(() => looks > 2, 2_000)
    await sleep(40)
    const { capture } = inbox.list("4566", "external")
    inbox.shutdown()
    assert.equal(capture.state, "on")
    assert.equal(capture.error, undefined)
    assert.ok(calls.filter((c) => c.name === "sqs.ReceiveMessage").length > 10)
  })

  test("switched off, it releases pools in a region that isn't enabled and says its setup is left", async () => {
    const east = standIn()
    const south = standIn({}, "af-south-1")
    const instance = regional({ "us-east-1": east, "af-south-1": south })
    instance.enabledRegions = async () => ["us-east-1"]
    const inbox = new Inbox({ tickMs: 20 })
    await assert.rejects(
      inbox.capture("4566", instance, false),
      /the setup in af-south-1: it isn't enabled on this instance/,
    )
    const southNames = south.calls.map((c) => c.name)
    assert.ok(southNames.includes("cognitoidentityprovider.UpdateUserPool"))
    assert.ok(!southNames.includes("lambda.DeleteFunction"), "tore down in a disabled region")
    assert.ok(east.calls.some((c) => c.name === "lambda.DeleteFunction"))
  })

  test("switched off, a region that isn't enabled and has none of capture's pools is no leftover", async () => {
    const east = standIn()
    const south = standIn({
      "cognitoidentityprovider.ListUserPools": () => ({ UserPools: [] }),
      "sqs.GetQueueUrl": () => {
        throw new EngineError("instance", "The security token included in the request is invalid.")
      },
    })
    const instance = regional({ "us-east-1": east, "af-south-1": south })
    instance.enabledRegions = async () => ["us-east-1"]
    const status = await new Inbox({ tickMs: 20 }).capture("4566", instance, false)
    assert.equal(status.state, "off")
    assert.deepEqual(writes(south.calls), [])
  })

  test("switched off without knowing the enabled regions, it still tries everything and the role", async () => {
    const { instance, calls } = standIn()
    instance.enabledRegions = async () => {
      throw new EngineError("instance", "Account is down")
    }
    const inbox = new Inbox({ tickMs: 20 })
    await assert.rejects(
      inbox.capture("4566", instance, false),
      /the enabled regions: Account is down/,
    )
    const names = calls.map((c) => c.name)
    assert.ok(names.includes("lambda.DeleteFunction"))
    assert.ok(names.includes("iam.DeleteRole"))
    // Capture is off, and says what switching it off left.
    const { capture } = inbox.list("4566", "external")
    assert.equal(capture.state, "off")
    assert.match(capture.error ?? "", /^switching capture off didn't finish; retry/)
  })

  test("its role may send to capture's queue in any region", () => {
    assert.equal(
      inAnyRegion("arn:aws:sqs:eu-west-1:000000000000:aws-emulator-ui-inbox"),
      "arn:aws:sqs:*:000000000000:aws-emulator-ui-inbox",
    )
  })

  test("two switches on at once leave one loop, which switching off stops", async () => {
    const { instance, calls } = standIn()
    const inbox = new Inbox({ tickMs: 20 })
    await Promise.all([
      inbox.capture("4566", instance, true),
      inbox.capture("4566", instance, true),
    ])
    await sleep(100)
    await inbox.capture("4566", instance, false)
    const after = calls.length
    await sleep(150)
    assert.equal(calls.length, after, "a loop kept calling the instance after capture was off")
  })
})

describe("capture on a real emulator", { skip: skipWithoutEmulator }, () => {
  let emulator: RealEmulator
  let inbox: Inbox
  let instance: InboxInstance
  let id: string

  const call = (service: string, operation: string, input?: unknown) =>
    instance.callIn("us-east-1")(service, operation, input)

  before(async () => {
    emulator = await startRealEmulator()
    id = emulator.instance.id
    const { caller, store } = emulator
    // As the engine builds it, but external, so capture can be switched off.
    instance = {
      ownership: "external",
      // af-south-1 is an opt-in region the emulator keeps disabled: capture must skip it.
      regions: ["af-south-1", "eu-west-1", "us-east-1"],
      enabledRegions: () => enabledAmong(["af-south-1", "eu-west-1", "us-east-1"], call),
      callIn: (region) => async (service, operation, input) => {
        const result = await caller.call({
          instance: id,
          region: regionFor(service, region),
          service,
          operation,
          input,
        })
        return result.output as Record<string, unknown>
      },
      updateMembers: async () => {
        const model = await store.service(
          store.catalogFor(emulator.instance.release),
          "cognitoidentityprovider",
        )
        const update = model.operations.find((operation) => operation.name === "UpdateUserPool")
        return (model.shapes.get(update?.input ?? "")?.members ?? []).map((member) => member.name)
      },
    }
    inbox = new Inbox()
  })

  after(async () => {
    await inbox.shutdown()
    await emulator.stop()
  })

  /** A user pool with settings an UpdateUserPool that forgot them would reset. */
  async function createPool(name: string, lambdaConfig?: object): Promise<string> {
    const created = await call("cognitoidentityprovider", "CreateUserPool", {
      ...(lambdaConfig ? { LambdaConfig: lambdaConfig } : {}),
      PoolName: name,
      AutoVerifiedAttributes: ["email"],
      Policies: {
        PasswordPolicy: { MinimumLength: 12, RequireSymbols: false, RequireUppercase: true },
      },
      EmailVerificationSubject: "Your code for the probe",
      EmailVerificationMessage: "Your code is {####}",
      AccountRecoverySetting: {
        RecoveryMechanisms: [{ Name: "verified_email", Priority: 1 }],
      },
      UserPoolTags: { team: "inbox" },
    })
    return (created.UserPool as { Id: string }).Id
  }

  async function describePool(poolId: string): Promise<Record<string, unknown>> {
    const described = await call("cognitoidentityprovider", "DescribeUserPool", {
      UserPoolId: poolId,
    })
    return described.UserPool as Record<string, unknown>
  }

  /** A pool's settings, without the ones capture changes and the ones any update changes. */
  function settings(pool: Record<string, unknown>): Record<string, unknown> {
    const { LambdaConfig, LastModifiedDate, ...rest } = pool
    return rest
  }

  test("captures a sign-up's code, which confirms the user, and keeps the pool's settings", async () => {
    const poolId = await createPool("captured")
    const before = await describePool(poolId)
    const client = await call("cognitoidentityprovider", "CreateUserPoolClient", {
      UserPoolId: poolId,
      ClientName: "app",
      ExplicitAuthFlows: ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
    })
    const clientId = (client.UserPoolClient as { ClientId: string }).ClientId

    const status = await inbox.capture(id, instance, true)
    assert.equal(status.switchable, true)
    await waitUntil(() => {
      const pools = inbox.list(id, "external").capture.pools
      return pools.some((pool) => pool.userPoolId === poolId && pool.captured)
    }, 90_000)
    assert.deepEqual(settings(await describePool(poolId)), settings(before))

    await call("cognitoidentityprovider", "SignUp", {
      ClientId: clientId,
      Username: "alice",
      Password: "Passw0rdPassw0rd",
      UserAttributes: [{ Name: "email", Value: "alice@example.com" }],
    })
    await waitUntil(() => inbox.list(id, "external").messages.length > 0, 30_000)
    const [message] = inbox.list(id, "external").messages
    assert.equal(message.error, undefined)
    assert.equal(message.trigger, "CustomEmailSender_SignUp")
    assert.equal(message.medium, "email")
    assert.equal(message.userPoolId, poolId)
    assert.equal(message.userName, "alice")
    assert.equal(message.destination, "alice@example.com")
    assert.match(message.code ?? "", /^\d{6}$/)

    await call("cognitoidentityprovider", "ConfirmSignUp", {
      ClientId: clientId,
      Username: "alice",
      ConfirmationCode: message.code,
    })
    const user = await call("cognitoidentityprovider", "AdminGetUser", {
      UserPoolId: poolId,
      Username: "alice",
    })
    assert.equal(user.UserStatus, "CONFIRMED")

    await call("cognitoidentityprovider", "ForgotPassword", {
      ClientId: clientId,
      Username: "alice",
    })
    await waitUntil(
      () => inbox.list(id, "external").messages[0]?.trigger === "CustomEmailSender_ForgotPassword",
      30_000,
    )
    const reset = inbox.list(id, "external").messages[0]
    await call("cognitoidentityprovider", "ConfirmForgotPassword", {
      ClientId: clientId,
      Username: "alice",
      ConfirmationCode: reset.code,
      Password: "NewPassw0rd2026",
    })
  })

  test("captures a code from a pool in another region, through that region's own setup", async () => {
    const west = instance.callIn("eu-west-1")
    const created = await west("cognitoidentityprovider", "CreateUserPool", {
      PoolName: "west",
      AutoVerifiedAttributes: ["email"],
    })
    const poolId = (created.UserPool as { Id: string }).Id
    const client = await west("cognitoidentityprovider", "CreateUserPoolClient", {
      UserPoolId: poolId,
      ClientName: "app",
    })
    const clientId = (client.UserPoolClient as { ClientId: string }).ClientId
    await waitUntil(() => {
      const pools = inbox.list(id, "external").capture.pools
      return pools.some((pool) => pool.userPoolId === poolId && pool.captured)
    }, 90_000)
    const pool = inbox.list(id, "external").capture.pools.find((p) => p.userPoolId === poolId)
    assert.equal(pool?.region, "eu-west-1")
    // Its triggers name eu-west-1's forwarder: a trigger must be in its pool's region.
    const described = await west("cognitoidentityprovider", "DescribeUserPool", {
      UserPoolId: poolId,
    })
    const config = (
      described.UserPool as { LambdaConfig: { CustomEmailSender: { LambdaArn: string } } }
    ).LambdaConfig
    assert.match(config.CustomEmailSender.LambdaArn, /^arn:aws:lambda:eu-west-1:/)

    await west("cognitoidentityprovider", "SignUp", {
      ClientId: clientId,
      Username: "bob",
      // The default password policy: a symbol too.
      Password: "Passw0rd!Passw0rd",
      UserAttributes: [{ Name: "email", Value: "bob@example.com" }],
    })
    await waitUntil(
      () => inbox.list(id, "external").messages.some((m) => m.userPoolId === poolId),
      30_000,
    )
    const message = inbox.list(id, "external").messages.find((m) => m.userPoolId === poolId)
    assert.equal(message?.region, "eu-west-1")
    assert.equal(message?.error, undefined)
    assert.match(message?.code ?? "", /^\d{6}$/)
  })

  test("leaves a pool with its own custom sender key alone", async () => {
    const key = await call("kms", "CreateKey", { Description: "the person's own" })
    const theirKey = (key.KeyMetadata as { Arn: string }).Arn
    const poolId = await createPool("theirs", { KMSKeyID: theirKey })
    await waitUntil(() => {
      const pools = inbox.list(id, "external").capture.pools
      return pools.some((pool) => pool.userPoolId === poolId)
    }, 30_000)
    const listed = inbox
      .list(id, "external")
      .capture.pools.find((pool) => pool.userPoolId === poolId)
    assert.equal(listed?.captured, false)
    const config = (await describePool(poolId)).LambdaConfig as Record<string, unknown>
    assert.deepEqual(config, { KMSKeyID: theirKey })
  })

  test("lists a pool in a region that isn't enabled as not captured, and only there", async () => {
    const south = instance.callIn("af-south-1")
    const created = await south("cognitoidentityprovider", "CreateUserPool", { PoolName: "south" })
    const poolId = (created.UserPool as { Id: string }).Id
    await waitUntil(() => {
      const pools = inbox.list(id, "external").capture.pools
      return pools.some((pool) => pool.userPoolId === poolId)
    }, 30_000)
    const listed = inbox.list(id, "external").capture.pools.filter((p) => p.userPoolId === poolId)
    assert.deepEqual(listed, [
      {
        region: "af-south-1",
        userPoolId: poolId,
        name: "south",
        captured: false,
        reason: "af-south-1 isn't enabled on this instance",
      },
    ])
  })

  test("switched off after a restart, with its forwarder gone, removes the triggers and the rest", async () => {
    const pools = inbox.list(id, "external").capture.pools.filter((pool) => pool.captured)
    assert.ok(pools.length > 0)
    // As if the app quit with capture on, and the person deleted the forwarder meanwhile.
    inbox.shutdown()
    await call("lambda", "DeleteFunction", { FunctionName: forwarderName("us-east-1") })
    const status = await new Inbox().capture(id, instance, false)
    assert.equal(status.state, "off")
    assert.deepEqual(new Set(pools.map((pool) => pool.region)), new Set(["us-east-1", "eu-west-1"]))
    for (const pool of pools) {
      const described = await instance.callIn(pool.region)(
        "cognitoidentityprovider",
        "DescribeUserPool",
        { UserPoolId: pool.userPoolId },
      )
      const config = ((described.UserPool as Record<string, unknown>).LambdaConfig ?? {}) as Record<
        string,
        unknown
      >
      assert.equal(config.CustomEmailSender, undefined)
      assert.equal(config.CustomSMSSender, undefined)
      assert.equal(config.KMSKeyID, undefined)
    }
    for (const region of ["us-east-1", "eu-west-1"]) {
      await assert.rejects(
        instance.callIn(region)("lambda", "GetFunction", { FunctionName: forwarderName(region) }),
        (error) => error instanceof EngineError && error.code === "ResourceNotFoundException",
        `capture's forwarder is left in ${region}`,
      )
      const queues = await instance.callIn(region)("sqs", "ListQueues", {
        QueueNamePrefix: captureName,
      })
      assert.deepEqual(queues.QueueUrls ?? [], [], `capture's queue is left in ${region}`)
    }
  })

  test("the emulator keeps opt-in regions disabled, and refuses SQS there", async () => {
    const enabled = await enabledRegions(call)
    assert.ok(enabled.includes("us-east-1"))
    assert.ok(!enabled.includes("af-south-1"))
    await assert.rejects(instance.callIn("af-south-1")("sqs", "ListQueues", {}), /token/)
  })
})
