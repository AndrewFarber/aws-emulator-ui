// What the Inbox page says about a captured message and about capture. Plain
// functions, no React, so `just test-frontend` tests them under plain Node.

import { type CaptureStatus, captureForwarder, type InboxMessage } from "../../api/types.ts"

/** Whether a role or function is capture's forwarder, by its exact name: no person's own. */
export function isCaptureForwarder(name: string): boolean {
  return name === captureForwarder
}

/** What each Cognito flow is called, by the part of triggerSource after the sender's name. */
const flows: Record<string, string> = {
  SignUp: "Sign-up",
  ResendCode: "Resent code",
  ForgotPassword: "Password reset",
  UpdateUserAttribute: "Changed attribute",
  VerifyUserAttribute: "Attribute verification",
  AdminCreateUser: "Invitation",
  Authentication: "Sign-in",
  AccountTakeOverNotification: "Account takeover",
}

/** The flow a message came from: "CustomEmailSender_ForgotPassword" is "Password reset". */
export function flowLabel(trigger: string): string {
  const flow = trigger.slice(trigger.indexOf("_") + 1)
  return flows[flow] ?? flow
}

/** What the code is: an invitation carries a temporary password, every other flow a code. */
export function secretLabel(message: InboxMessage): string {
  return message.trigger.endsWith("_AdminCreateUser") ? "temporary password" : "code"
}

/** One line on where capture is, for the page's header. */
export function captureSummary(capture: CaptureStatus): string {
  const captured = capture.pools.filter((pool) => pool.captured).length
  const pools = captured === 1 ? "1 user pool" : `${captured} user pools`
  switch (capture.state) {
    case "off":
      // An error while off: switching it off may have left part of capture on the instance.
      return capture.error
        ? "Capture is off on this instance, but switching it off may not have removed everything."
        : "Capture is off on this instance."
    case "waiting":
      // Pools while waiting are ones capture can't take: their regions aren't enabled.
      return capture.pools.length > 0
        ? "No user pool on this instance can be captured yet; each one below says why."
        : "Capture starts once this instance has a user pool; until then it sets nothing up."
    case "starting":
      return "Setting capture up on this instance…"
    case "failed":
      return "Capture failed on this instance; it's trying again."
    case "on":
      return `Capturing every code Cognito sends from ${pools}.`
  }
}

/** The title over capture's error: what failed. */
export function captureErrorTitle(capture: CaptureStatus): string {
  switch (capture.state) {
    case "off":
      return "Switching capture off didn't finish"
    case "failed":
      return "Capture failed"
    default:
      return "Capture failed in some regions"
  }
}
