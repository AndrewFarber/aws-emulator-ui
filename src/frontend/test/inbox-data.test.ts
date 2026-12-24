// What the Inbox page says about a captured message and about capture (features/inbox/inbox-data.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import type { CaptureStatus, InboxMessage } from "../src/api/types.ts"
import {
  captureErrorTitle,
  captureSummary,
  flowLabel,
  isCaptureForwarder,
  secretLabel,
} from "../src/features/inbox/inbox-data.ts"

test("capture's own role is told apart from a person's, so pickers leave it out", () => {
  assert.equal(isCaptureForwarder("aws-emulator-ui-inbox-forwarder"), true)
  assert.equal(isCaptureForwarder("aws-emulator-ui-lambda-role"), false)
  assert.equal(isCaptureForwarder("my-inbox-role"), false)
  // A person's own role that only starts with capture's prefix stays pickable.
  assert.equal(isCaptureForwarder("aws-emulator-ui-inbox-test"), false)
})

const message = (trigger: string): InboxMessage => ({
  id: "1",
  received: "2026-12-23T10:00:00.000Z",
  region: "us-east-1",
  userPoolId: "us-east-1_abc",
  userName: "alice",
  trigger,
  medium: "email",
  code: "099533",
})

test("a message's flow is named from its trigger source, by email or SMS alike", () => {
  assert.equal(flowLabel("CustomEmailSender_ForgotPassword"), "Password reset")
  assert.equal(flowLabel("CustomSMSSender_SignUp"), "Sign-up")
  assert.equal(flowLabel("CustomEmailSender_AdminCreateUser"), "Invitation")
  // A flow a newer release adds keeps its own name.
  assert.equal(flowLabel("CustomEmailSender_SomethingNew"), "SomethingNew")
})

test("an invitation carries a temporary password; every other flow a code", () => {
  assert.equal(secretLabel(message("CustomEmailSender_AdminCreateUser")), "temporary password")
  assert.equal(secretLabel(message("CustomSMSSender_Authentication")), "code")
})

test("capture's summary counts only the pools it captures", () => {
  const capture: CaptureStatus = {
    state: "on",
    switchable: false,
    pools: [
      { region: "us-east-1", userPoolId: "a", name: "a", captured: true },
      {
        region: "us-east-1",
        userPoolId: "b",
        name: "b",
        captured: false,
        reason: "its own custom sender",
      },
    ],
  }
  assert.equal(captureSummary(capture), "Capturing every code Cognito sends from 1 user pool.")
  assert.equal(
    captureSummary({ ...capture, state: "off", pools: [] }),
    "Capture is off on this instance.",
  )
  assert.match(captureSummary({ ...capture, state: "waiting", pools: [] }), /has a user pool/)
})

test("a switch-off that didn't finish shows capture off, not retrying", () => {
  const unfinished: CaptureStatus = {
    state: "off",
    switchable: true,
    error: "switching capture off didn't finish; retry to remove the rest.",
    pools: [],
  }
  assert.doesNotMatch(captureSummary(unfinished), /trying again/)
  assert.match(captureSummary(unfinished), /off .* may not have removed everything/)
  assert.equal(captureErrorTitle(unfinished), "Switching capture off didn't finish")
  assert.equal(captureErrorTitle({ ...unfinished, state: "failed" }), "Capture failed")
  assert.equal(captureErrorTitle({ ...unfinished, state: "on" }), "Capture failed in some regions")
})

test("waiting with pools it can't take says so, rather than waiting for a pool", () => {
  const waiting: CaptureStatus = { state: "waiting", switchable: true, pools: [] }
  assert.match(captureSummary(waiting), /once this instance has a user pool/)
  const south = {
    region: "af-south-1",
    userPoolId: "af-south-1_abc",
    name: "south",
    captured: false,
    reason: "af-south-1 isn't enabled on this instance",
  }
  assert.match(captureSummary({ ...waiting, pools: [south] }), /can be captured yet/)
})
