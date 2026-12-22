// The STS console's plain logic: who a trust policy lets in, lifetimes, and
// credentials as a person pastes them.

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { exportLines, profileBlock, profileName } from "../src/features/sts/credentials.ts"
import {
  lifetimeLabel,
  parseDuration,
  sessionTokenMaximum,
  shortestSession,
} from "../src/features/sts/lifetimes.ts"
import { trustOf } from "../src/features/sts/trust.ts"

const account = "000000000000"
const caller = "arn:aws:iam::000000000000:user/emulator"

function policy(...statements: object[]): string {
  return JSON.stringify({ Version: "2012-10-17", Statement: statements })
}

describe("trust policies", () => {
  test("the account's root lets the caller in", () => {
    const trust = trustOf(
      policy({
        Effect: "Allow",
        Principal: { AWS: `arn:aws:iam::${account}:root` },
        Action: "sts:AssumeRole",
      }),
      account,
      caller,
    )
    assert.deepEqual(trust, {
      assumable: true,
      principals: ["this account"],
      externalId: undefined,
    })
  })

  test("the account ID alone, anyone, or the caller's own ARN let the caller in", () => {
    for (const principal of [account, "*", caller]) {
      const document = policy({
        Effect: "Allow",
        Principal: { AWS: principal },
        Action: "sts:AssumeRole",
      })
      assert.equal(trustOf(document, account, caller).assumable, true, principal)
    }
    const star = policy({ Effect: "Allow", Principal: "*", Action: "sts:*" })
    assert.deepEqual(trustOf(star, account, caller).principals, ["anyone"])
  })

  test("a service-only role isn't assumable, and says which service may", () => {
    const trust = trustOf(
      policy({
        Effect: "Allow",
        Principal: { Service: "lambda.amazonaws.com" },
        Action: "sts:AssumeRole",
      }),
      account,
      caller,
    )
    assert.deepEqual(trust, {
      assumable: false,
      principals: ["lambda.amazonaws.com"],
      externalId: undefined,
    })
  })

  test("another principal, a Deny, or another action don't let the caller in", () => {
    const other = policy({
      Effect: "Allow",
      Principal: { AWS: ["arn:aws:iam::000000000000:role/ci"] },
      Action: ["sts:AssumeRole"],
    })
    assert.deepEqual(trustOf(other, account, caller).principals, [
      "arn:aws:iam::000000000000:role/ci",
    ])
    assert.equal(trustOf(other, account, caller).assumable, false)
    const denied = policy({ Effect: "Deny", Principal: { AWS: account }, Action: "sts:AssumeRole" })
    assert.equal(trustOf(denied, account, caller).assumable, false)
    const web = policy({
      Effect: "Allow",
      Principal: { Federated: "arn:aws:iam::000000000000:oidc-provider/issuer.example.com" },
      Action: "sts:AssumeRoleWithWebIdentity",
    })
    assert.deepEqual(trustOf(web, account, caller), {
      assumable: false,
      principals: [],
      externalId: undefined,
    })
  })

  test("an external ID the condition requires is read", () => {
    const document = policy({
      Effect: "Allow",
      Principal: { AWS: `arn:aws:iam::${account}:root` },
      Action: "sts:AssumeRole",
      Condition: { StringEquals: { "sts:ExternalId": "SUPPLY-ME" } },
    })
    assert.equal(trustOf(document, account, caller).externalId, "SUPPLY-ME")
  })

  test("a document that isn't a policy lets nobody in", () => {
    assert.deepEqual(trustOf("not json", account, caller), {
      assumable: false,
      principals: [],
      externalId: undefined,
    })
    assert.deepEqual(trustOf("{}", account, caller).principals, [])
  })
})

describe("lifetimes", () => {
  test("a duration is whole seconds within its range", () => {
    assert.equal(parseDuration("3600", shortestSession, 7200), 3600)
    assert.equal(parseDuration("899", shortestSession, 7200), undefined)
    assert.equal(parseDuration("7201", shortestSession, 7200), undefined)
    assert.equal(parseDuration("90.5", shortestSession, 7200), undefined)
    assert.equal(parseDuration("", shortestSession, 7200), undefined)
    assert.equal(
      parseDuration(String(sessionTokenMaximum), shortestSession, sessionTokenMaximum),
      129600,
    )
  })

  test("lifetimes read in hours and minutes", () => {
    assert.equal(lifetimeLabel(900), "15 min")
    assert.equal(lifetimeLabel(3600), "1 h")
    assert.equal(lifetimeLabel(5400), "1 h 30 min")
    assert.equal(lifetimeLabel(129600), "36 h")
  })
})

describe("credentials to paste", () => {
  const keys = { accessKeyId: "EMULKEY", secretAccessKey: "secret", sessionToken: "token" }
  const instance = {
    endpoint: "https://127.0.0.1:9297",
    caBundle: "/home/me/.aws/emulator/9297/ca.pem",
    region: "us-east-1",
  }

  test("export lines point the shell at the instance", () => {
    assert.equal(
      exportLines(keys, instance),
      [
        "export AWS_ACCESS_KEY_ID=EMULKEY",
        "export AWS_SECRET_ACCESS_KEY=secret",
        "export AWS_SESSION_TOKEN=token",
        "export AWS_ENDPOINT_URL=https://127.0.0.1:9297",
        "export AWS_REGION=us-east-1",
        "export AWS_CA_BUNDLE=/home/me/.aws/emulator/9297/ca.pem",
        "",
      ].join("\n"),
    )
    assert.doesNotMatch(exportLines(keys, { ...instance, caBundle: undefined }), /AWS_CA_BUNDLE/)
    assert.match(
      exportLines(keys, { ...instance, caBundle: "/home/my name/ca.pem" }),
      /^export AWS_CA_BUNDLE='\/home\/my name\/ca\.pem'$/m,
    )
  })

  test("a profile has the keys for credentials and the instance for config", () => {
    const block = profileBlock(keys, instance, "emulator-ui")
    assert.match(block, /^\[emulator-ui\]\naws_access_key_id = EMULKEY\n/m)
    assert.match(block, /^aws_session_token = token$/m)
    assert.match(block, /^\[profile emulator-ui\]\nendpoint_url = https:\/\/127\.0\.0\.1:9297\n/m)
    assert.match(block, /^ca_bundle = \/home\/me\/\.aws\/emulator\/9297\/ca\.pem$/m)
  })

  test("a profile's name comes from the session's name", () => {
    assert.equal(profileName("ci@deploy"), "ci-deploy")
    assert.equal(profileName("emulator-ui"), "emulator-ui")
    assert.equal(profileName(""), "emulator-ui")
  })
})

test("an IAM user's access key: no session token line or entry", () => {
  const keys = { accessKeyId: "AKIAEXAMPLE", secretAccessKey: "secret" }
  const instance = { endpoint: "https://127.0.0.1:4566", region: "us-east-1" }
  assert.doesNotMatch(exportLines(keys, instance), /AWS_SESSION_TOKEN/)
  assert.doesNotMatch(profileBlock(keys, instance, "app"), /aws_session_token/)
  assert.match(exportLines(keys, instance), /^export AWS_ACCESS_KEY_ID=AKIAEXAMPLE$/m)
})
