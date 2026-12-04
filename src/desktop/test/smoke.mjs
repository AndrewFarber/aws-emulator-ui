// Drives the built desktop app through what the old web UI did, against a
// fresh instance it starts itself, then quits and checks the instance stopped.
//
// Environment:
//   ELECTRON_PATH          the Electron binary (nixpkgs' electron)
//   SLIPWORK_ENGINE        the built slipwork-engine
//   SLIPWORK_RENDERER_DIR  the built UI
//   SMOKE_PORT             a free port for the instance; the next port must be free too
//   SMOKE_SCREENSHOTS      optional folder for screenshots
//   SMOKE_APP_DIR          optional app folder (default: src/desktop), such as the
//                          packaged app's share/slipwork-desktop
//
// It runs with a temporary HOME, so it never touches ~/.aws/emulator.

import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createConnection } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { _electron as electron } from "playwright-core"

const appDir = process.env.SMOKE_APP_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..")
const port = process.env.SMOKE_PORT
const screenshots = process.env.SMOKE_SCREENSHOTS
const timeout = 60_000

for (const name of ["ELECTRON_PATH", "SLIPWORK_ENGINE", "SLIPWORK_RENDERER_DIR", "SMOKE_PORT"]) {
  assert.ok(process.env[name], `${name} is required`)
}

const home = mkdtempSync(join(tmpdir(), "slipwork-smoke-"))
const files = mkdtempSync(join(tmpdir(), "slipwork-smoke-files-"))
const upload = join(files, "hello.txt")
const downloaded = join(files, "downloaded.txt")
writeFileSync(upload, "hello from the smoke test\n")
if (screenshots) mkdirSync(screenshots, { recursive: true })

/** Launches the app and returns it with its window. */
async function launchApp() {
  const launched = await electron.launch({
    executablePath: process.env.ELECTRON_PATH,
    // On X11, so it draws on Xvfb's display. In a Wayland session Electron would otherwise
    // open on the desktop, where a window covering it stops it drawing and a screenshot
    // then waits forever.
    args: ["--ozone-platform=x11", appDir],
    env: { ...process.env, HOME: home, WAYLAND_DISPLAY: "" },
    timeout,
  })
  const firstWindow = await launched.firstWindow()
  firstWindow.setDefaultTimeout(timeout)
  return { app: launched, window: firstWindow }
}

/**
 * How the instance dropdown names an instance that answers: its ID and
 * release, with no state after them ("aws-emulator:9481 · 1.0.1046").
 */
function answering(instancePort) {
  return new RegExp(`^aws-emulator:${instancePort} · [\\d.]+$`)
}

/** Starts an instance on the port through the UI and waits until it answers. */
async function startInstance(page, instancePort) {
  await page.getByRole("button", { name: "Start instance" }).first().click()
  await page.getByLabel("Port").fill(instancePort)
  await page.getByRole("button", { name: "Start", exact: true }).click()
  await page.getByRole("button", { name: answering(instancePort) }).waitFor()
}

const { app, window } = await launchApp()

async function shot(name) {
  if (screenshots) await window.screenshot({ path: join(screenshots, `${name}.png`) })
}

// The save dialog is native, so nothing can click it: answer it here.
await app.evaluate(({ dialog }, filePath) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath })
}, downloaded)

await window.getByText("No instance is running").waitFor()
// With no instance, there is nothing to look at: no panel and no page.
assert.equal(await window.getByRole("navigation", { name: "Main" }).count(), 0)
assert.equal(await window.getByRole("heading", { name: "S3 buckets" }).count(), 0)
await shot("1-no-instance")

console.log(`start an instance on port ${port}`)
await startInstance(window, port)
await shot("2-instance-ready")

console.log("the instance dropdown lists it, chosen, with its release")
await window.getByRole("button", { name: answering(port) }).click()
const chosen = window.getByRole("menuitemradio", { name: answering(port) })
await chosen.waitFor()
assert.equal(await chosen.getAttribute("aria-checked"), "true")
await shot("2-instance-menu")
await window.keyboard.press("Escape")
await chosen.waitFor({ state: "hidden" })

console.log("create a bucket")
await window.getByRole("button", { name: "Create bucket" }).click()
await window.getByLabel("Bucket name").fill("smoke-bucket")
await window.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "s3://smoke-bucket/" }).waitFor()

console.log("upload a file")
await window.getByRole("button", { name: "Upload" }).click()
await window.locator('input[type="file"]').setInputFiles(upload)
await window.getByRole("dialog").getByRole("button", { name: "Upload" }).click()
await window.getByRole("cell", { name: "hello.txt", exact: true }).waitFor()
await shot("3-uploaded")

console.log("download it")
await window.getByRole("button", { name: "Download hello.txt" }).click()
await window.getByText("Saved hello.txt").waitFor()
assert.equal(readFileSync(downloaded, "utf8"), "hello from the smoke test\n")

console.log("delete it")
await window.getByRole("button", { name: "Delete s3://smoke-bucket/hello.txt" }).click()
await window.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
await window.getByText("This bucket is empty").waitFor()

console.log("change one bucket setting of each kind")
await window.getByRole("button", { name: "Settings", exact: true }).click()
const settingsNav = window.getByRole("navigation", { name: "Settings" })
// Toasts stack at the bottom right, where a long setting's Save button ends up. Their timers
// pause while the window is inactive (always, under Xvfb) or the pointer is over them, so they
// never leave on their own here: close them all before each setting.
const toasts = window.getByRole("region", { name: "Notifications" }).locator('[data-slot="toast"]')
async function closeToast(title) {
  const toast = toasts.filter({ hasText: title })
  await toast.getByRole("button", { name: "Close toast" }).click()
  await toast.waitFor({ state: "detached" })
}
async function closeAllToasts() {
  while ((await toasts.count()) > 0) {
    const title = await toasts.first().locator('[data-slot="toast-title"]').textContent()
    await closeToast(title)
  }
}
async function openSetting(title) {
  await closeAllToasts()
  await settingsNav.getByRole("button", { name: title, exact: true }).click()
  await window.getByRole("heading", { name: title, exact: true }).waitFor()
}
async function saveSetting(title) {
  await window.getByRole("button", { name: "Save", exact: true }).click()
  // Saved and read back: a set setting can be removed.
  await window.getByRole("button", { name: "Remove", exact: true }).waitFor()
  await closeToast(`Saved ${title}`)
}

// toggle
await openSetting("Versioning")
await window.getByRole("switch", { name: "Versioning" }).click()
await closeToast("Versioning: Enabled")

// document
await openSetting("Bucket policy")
await window
  .getByRole("textbox", { name: "Bucket policy" })
  .fill(
    '{"Version":"2012-10-17","Statement":[{"Effect":"Deny","Principal":"*","Action":"s3:DeleteBucket","Resource":"arn:aws:s3:::smoke-bucket"}]}',
  )
await saveSetting("Bucket policy")

// keyValue
await openSetting("Tags")
await window.getByRole("button", { name: "Add", exact: true }).click()
await window.getByRole("textbox", { name: "Key 1" }).fill("team")
await window.getByRole("textbox", { name: "Value 1" }).fill("smoke")
await saveSetting("Tags")

// ruleList
await openSetting("CORS rules")
await window.getByRole("button", { name: "Add rule" }).click()
await window.getByRole("button", { name: "Add to AllowedMethods" }).click()
await window.getByRole("textbox", { name: "AllowedMethods 1" }).fill("GET")
await window.getByRole("button", { name: "Add to AllowedOrigins" }).click()
await window.getByRole("textbox", { name: "AllowedOrigins 1" }).fill("https://example.com")
await saveSetting("CORS rules")
await shot("5-bucket-setting")

// collection
await openSetting("Request metrics")
await window.getByLabel("Id", { exact: true }).fill("all")
await window.getByRole("button", { name: "Save", exact: true }).click()
await window
  .getByRole("toolbar", { name: "Configurations" })
  .getByRole("button", { name: "all" })
  .waitFor()
await closeToast("Saved Request metrics")

// form
await openSetting("Static website")
await window.getByRole("button", { name: /^Show \d+ optional members$/ }).click()
await window.getByRole("button", { name: "Add IndexDocument" }).click()
await window.getByLabel("Suffix", { exact: true }).fill("index.html")
await saveSetting("Static website")

console.log("follow the breadcrumb back to the bucket")
const breadcrumb = window.getByRole("navigation", { name: "breadcrumb" })
await breadcrumb.getByRole("button", { name: "smoke-bucket", exact: true }).click()
await window.getByRole("heading", { name: "s3://smoke-bucket/" }).waitFor()

console.log("see what the release covers")
const mainNav = window.getByRole("navigation", { name: "Main" })
await mainNav.getByRole("button", { name: "Catalog", exact: true }).click()
const s3Row = window.getByRole("row", { name: /Amazon Simple Storage Service/ })
await s3Row.getByRole("cell", { name: "115", exact: true }).waitFor()
const sqsRow = window.getByRole("row", { name: /Amazon Simple Queue Service/ })
await sqsRow.getByRole("cell", { name: "23", exact: true }).waitFor()
await shot("6-catalog")

console.log("tag the bucket through a form built from the schema")
await s3Row.getByRole("button", { name: "Amazon Simple Storage Service" }).click()
// S3 has its own UI, so the panel shows its operations under S3, not Catalog.
const operationsEntry = mainNav.getByRole("button", { name: "Operations", exact: true })
await operationsEntry.waitFor()
assert.equal(await operationsEntry.getAttribute("aria-current"), "page")
await window.getByText("Choose an operation", { exact: true }).waitFor()
await shot("6-operations")

console.log("filter the operations by level, then by a name nothing has")
await window.getByRole("combobox", { name: "Coverage level" }).click()
await shot("6-coverage-levels")
await window.getByRole("option", { name: /^Not implemented/ }).click()
await window.getByText(/^\d+ of 115 operations match$/).waitFor()
await window.getByLabel("Find an operation").fill("NoSuchOperation")
await window.getByText("No operation matches these filters.").waitFor()
await window.getByRole("button", { name: "Clear filters" }).click()
await window.getByText("115 operations", { exact: true }).waitFor()
async function chooseOperation(name) {
  await window.getByLabel("Find an operation").fill(name)
  await window.getByRole("navigation", { name: "Operations" }).getByRole("button", { name }).click()
  await window.getByRole("heading", { name, exact: true }).waitFor()
}
await chooseOperation("PutBucketTagging")
await window.getByLabel("Bucket", { exact: true }).fill("smoke-bucket")
await window.getByRole("button", { name: "Add to TagSet" }).click()
await window.getByLabel("Key", { exact: true }).fill("team")
await window.getByLabel("Value", { exact: true }).fill("smoke")
await window.getByRole("button", { name: "Call PutBucketTagging" }).click()
await window.getByRole("region", { name: "Output" }).waitFor()

await chooseOperation("GetBucketTagging")
await window.getByLabel("Bucket", { exact: true }).fill("smoke-bucket")
await window.getByRole("button", { name: "Call GetBucketTagging" }).click()
await window.getByRole("region", { name: "Output" }).getByText('"smoke"').waitFor()
await shot("7-call")

console.log("a stub answers 501")
await chooseOperation("GetBucketMetadataTableConfiguration")
await window.getByLabel("Bucket", { exact: true }).fill("smoke-bucket")
await window.getByRole("button", { name: "Call GetBucketMetadataTableConfiguration" }).click()
await window.getByText("The instance doesn't implement this (501)").waitFor()

console.log("SQS: create a queue, send a message, show it (it stays available), delete it")
await mainNav.getByRole("button", { name: "SQS", exact: true }).click()
await window.getByRole("heading", { name: "SQS queues" }).waitFor()
await window.getByRole("button", { name: "Create queue" }).click()
await window.getByLabel("Queue name").fill("smoke-queue")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-queue", exact: true }).waitFor()
await window.getByRole("button", { name: "Send message" }).click()
await window.getByLabel("Body").fill("hello from the smoke test")
await window.getByRole("dialog").getByRole("button", { name: "Send", exact: true }).click()
await window.getByText("Sent a message to smoke-queue").waitFor()
const receivedList = window.getByRole("list", { name: "Received messages" })
await window.getByRole("button", { name: "Show messages" }).click()
await window.getByText("1 shown; still available.").waitFor()
await receivedList.getByText("hello from the smoke test").waitFor()
// Showing leaves the message available, unlike a consumer's receive.
const count = (label) =>
  window.locator('dl[aria-label="Messages"] > div', { hasText: label }).locator("dd")
await window.waitForFunction(
  ([available, inFlight]) =>
    document.querySelector(available)?.textContent === "1" &&
    document.querySelector(inFlight)?.textContent === "0",
  [
    'dl[aria-label="Messages"] > div:nth-child(1) dd',
    'dl[aria-label="Messages"] > div:nth-child(2) dd',
  ],
)
assert.equal(await count("Available").textContent(), "1")
await shot("8-sqs")
await receivedList.getByRole("button", { name: /^Delete message / }).click()
await window.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
await receivedList.getByText("hello from the smoke test").waitFor({ state: "detached" })

console.log("SNS: create a topic, subscribe the queue, publish, see it arrive in the queue")
await mainNav.getByRole("button", { name: "SNS", exact: true }).click()
await window.getByRole("heading", { name: "SNS topics" }).waitFor()
await window.getByRole("button", { name: "Create topic" }).click()
await window.getByLabel("Topic name").fill("smoke-topic")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-topic", exact: true }).waitFor()
await window.getByRole("button", { name: "Subscribe", exact: true }).click()
await window.getByRole("combobox", { name: "Queue" }).click()
await window.getByRole("option", { name: "smoke-queue" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Subscribe", exact: true }).click()
await window.getByRole("table", { name: "Subscriptions" }).getByText("sqs").waitFor()
await window.getByRole("button", { name: "Publish", exact: true }).click()
await window.getByLabel("Message", { exact: true }).fill("hello through SNS")
await window.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click()
await window.getByText("Published a message").waitFor()
await window.keyboard.press("Escape")
await shot("10-sns")
await mainNav.getByRole("button", { name: "SQS", exact: true }).click()
await window.getByRole("button", { name: "smoke-queue", exact: true }).click()
await window.getByRole("button", { name: "Show messages" }).click()
await receivedList.getByText(/hello through SNS/).waitFor()

console.log("Secrets Manager: create a secret, reveal its value")
await mainNav.getByRole("button", { name: "Secrets Manager", exact: true }).click()
await window.getByRole("heading", { name: "Secrets", exact: true }).waitFor()
await window.getByRole("button", { name: "Create secret" }).click()
await window.getByRole("dialog").getByLabel("Name", { exact: true }).fill("smoke/secret")
await window.getByRole("dialog").getByLabel("Secret value").fill("s3cr3t-smoke")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke/secret", exact: true }).waitFor()
assert.equal(await window.getByText("s3cr3t-smoke").count(), 0)
await window.getByRole("button", { name: "Reveal value" }).click()
await window.getByText("s3cr3t-smoke").waitFor()
await shot("11-secret")

console.log("SSM: create a parameter, see it in the panel")
await mainNav.getByRole("button", { name: "SSM", exact: true }).click()
await window.getByRole("heading", { name: "SSM parameters" }).waitFor()
await window.getByRole("button", { name: "Create parameter" }).click()
await window.getByRole("dialog").getByLabel("Name", { exact: true }).fill("/smoke/greeting")
await window.getByRole("dialog").getByLabel("Value", { exact: true }).fill("hello parameter")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByText("hello parameter").first().waitFor()
await shot("12-ssm")

console.log("KMS: create a key, encrypt and decrypt with it")
await mainNav.getByRole("button", { name: "KMS", exact: true }).click()
await window.getByRole("heading", { name: "KMS keys" }).waitFor()
await window.getByRole("button", { name: "Create key" }).click()
await window.getByLabel("Alias (optional)").fill("smoke-key")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "alias/smoke-key" }).waitFor()
await window.getByLabel("Plaintext", { exact: true }).fill("round trip")
await window.getByRole("button", { name: "Encrypt", exact: true }).click()
await window.getByText("Ciphertext (base64)").first().waitFor()
await window.getByRole("tab", { name: "Decrypt" }).click()
await window.getByRole("button", { name: "Decrypt", exact: true }).click()
await window
  .getByRole("tabpanel", { name: "Decrypt" })
  .getByText("round trip", { exact: true })
  .waitFor()
await shot("13-kms")

console.log("EventBridge: a rule sends my.app events to the queue; put one, see it arrive")
await mainNav.getByRole("button", { name: "EventBridge", exact: true }).click()
await window.getByRole("heading", { name: "Event buses" }).waitFor()
await window.getByRole("button", { name: "default", exact: true }).click()
await window.getByRole("heading", { name: "default", exact: true }).waitFor()
await window.getByRole("button", { name: "Create rule" }).click()
await window.getByRole("dialog").getByLabel("Name", { exact: true }).fill("smoke-rule")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("table", { name: "Rules" }).getByText("smoke-rule").waitFor()
await window.getByRole("button", { name: "Show the targets of rule smoke-rule" }).click()
await window.getByRole("button", { name: "Add target" }).click()
await window.getByRole("combobox", { name: "Queue" }).click()
await window.getByRole("option", { name: "smoke-queue" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Add target", exact: true }).click()
await window
  .getByRole("table", { name: "Targets of rule smoke-rule" })
  .getByText(/smoke-queue/)
  .first()
  .waitFor()
await window.getByRole("button", { name: "Put events" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Put event", exact: true }).click()
await window.getByRole("dialog").getByText("Failed entries: 0").waitFor()
await window.keyboard.press("Escape")
await shot("14-eventbridge")
await mainNav.getByRole("button", { name: "SQS", exact: true }).click()
await window.getByRole("button", { name: "smoke-queue", exact: true }).click()
await window.getByRole("button", { name: "Show messages" }).click()
await receivedList
  .getByText(/my\.app/)
  .first()
  .waitFor()

console.log("CloudWatch Logs: create a group named with slashes, write an event, see it")
await mainNav.getByRole("button", { name: "CloudWatch Logs", exact: true }).click()
await window.getByRole("heading", { name: "Log groups" }).waitFor()
await window.getByRole("button", { name: "Create log group" }).click()
await window.getByRole("dialog").getByLabel("Name", { exact: true }).fill("/smoke/app")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "/smoke/app", exact: true }).waitFor()
await window.getByRole("button", { name: "Write a log event" }).click()
await window.getByLabel("New stream name").fill("smoke-stream")
await window.getByLabel("Message", { exact: true }).fill("hello from the logs smoke test")
await window.getByRole("dialog").getByRole("button", { name: "Write", exact: true }).click()
await window.getByText("hello from the logs smoke test").waitFor()
await shot("15-logs")

console.log("CloudWatch: an alarm notifies smoke-topic; set it to ALARM, see it reach the queue")
await mainNav.getByRole("button", { name: "CloudWatch", exact: true }).click()
await window.getByRole("heading", { name: "CloudWatch alarms" }).waitFor()
await window.getByRole("button", { name: "Create alarm" }).click()
const alarmDialog = window.getByRole("dialog")
await alarmDialog.getByLabel("Alarm name").fill("smoke-alarm")
await alarmDialog.getByLabel("Namespace").fill("Smoke")
await alarmDialog.getByLabel("Metric name").fill("Load")
await alarmDialog.getByLabel("Threshold").fill("10")
await alarmDialog.getByRole("combobox", { name: "Alarm action" }).click()
await window.getByRole("option", { name: "smoke-topic" }).click()
await alarmDialog.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-alarm", exact: true }).waitFor()
await window.getByRole("button", { name: "Set state" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Set state" }).click()
await window.getByText('Set alarm "smoke-alarm" to ALARM').waitFor()
await shot("18-cloudwatch-alarm")
await mainNav.getByRole("button", { name: "SQS", exact: true }).click()
await window.getByRole("button", { name: "smoke-queue", exact: true }).click()
await window.getByRole("button", { name: "Show messages" }).click()
await receivedList
  .getByText(/ALARM: \\"smoke-alarm\\"/)
  .first()
  .waitFor()

console.log("CloudWatch: put a datapoint, see the metric listed")
await mainNav.getByRole("button", { name: "CloudWatch", exact: true }).click()
await mainNav.getByRole("button", { name: "Metrics", exact: true }).click()
await window.getByRole("heading", { name: "CloudWatch metrics" }).waitFor()
await window.getByRole("button", { name: "Put metric data" }).click()
const putDialog = window.getByRole("dialog")
await putDialog.getByLabel("Namespace").fill("Smoke")
await putDialog.getByLabel("Metric name").fill("Load")
await putDialog.getByLabel("Value").fill("3")
await putDialog.getByRole("button", { name: "Put datapoint" }).click()
await window
  .getByRole("table", { name: "Metrics" })
  .getByRole("button", { name: "Load" })
  .first()
  .waitFor()
await shot("19-cloudwatch-metrics")

console.log("X-Ray: send a test trace, open it, see its timeline")
await mainNav.getByRole("button", { name: "X-Ray", exact: true }).click()
await window.getByRole("heading", { name: "Traces", exact: true }).waitFor()
await window.getByRole("button", { name: "Send a test trace" }).click()
await window.getByLabel("Service name").fill("checkout")
await window.getByLabel("Subsegment name").fill("database")
await window.getByRole("dialog").getByRole("button", { name: "Send", exact: true }).click()
await window.getByText(/^Sent trace 1-/).waitFor()
await window
  .getByRole("button", { name: /^1-[0-9a-f]{8}-/ })
  .first()
  .click()
const timeline = window.getByRole("list", { name: "Timeline" })
await timeline.getByRole("button", { name: /^checkout,/ }).waitFor()
await timeline.getByRole("button", { name: /^database,/ }).waitFor()
await shot("17-xray")

console.log("Route 53: create a zone, add an A record, look it up")
await mainNav.getByRole("button", { name: "Route 53", exact: true }).click()
await window.getByRole("heading", { name: "Hosted zones" }).waitFor()
await window.getByRole("button", { name: "Create hosted zone" }).click()
await window.getByLabel("Domain name").fill("smoke.example.com")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke.example.com.", exact: true }).waitFor()
await window.getByRole("button", { name: "Add record" }).click()
await window.getByLabel("Record name").fill("www")
await window.getByRole("dialog").getByLabel("Values", { exact: true }).fill("192.0.2.1")
await window.getByRole("dialog").getByRole("button", { name: "Save record" }).click()
const records = window.getByRole("table", { name: "Records" })
await records.getByRole("cell", { name: "www.smoke.example.com.", exact: true }).waitFor()
await window.getByLabel("Name to look up").fill("www")
await window.getByRole("button", { name: "Look up" }).click()
await window.getByText("NOERROR").waitFor()
await shot("16-route53")

console.log(
  "IAM: create a policy, a user with an access key and the policy, simulate; create a role",
)
await mainNav.getByRole("button", { name: "IAM", exact: true }).click()
await window.getByRole("heading", { name: "IAM users" }).waitFor()
await mainNav.getByRole("button", { name: "Policies", exact: true }).click()
await window.getByRole("heading", { name: "IAM policies" }).waitFor()
await window.getByRole("button", { name: "Create policy" }).click()
await window.getByRole("dialog").getByLabel("Policy name").fill("smoke-policy")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-policy", exact: true }).waitFor()
await mainNav.getByRole("button", { name: "Users", exact: true }).click()
await window.getByRole("button", { name: "Create user" }).click()
await window.getByRole("dialog").getByLabel("User name").fill("smoke-user")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-user", exact: true }).waitFor()
await window.getByRole("button", { name: "Create access key" }).click()
await window.getByRole("dialog", { name: "Access key created" }).waitFor()
await window.getByRole("button", { name: "Done" }).click()
await window.getByRole("button", { name: /^Delete access key / }).waitFor()
await window.getByRole("button", { name: "Attach policy" }).click()
await window.getByRole("button", { name: "Attach smoke-policy" }).click()
await window
  .getByRole("table", { name: "Attached policies" })
  .getByRole("button", { name: "smoke-policy", exact: true })
  .waitFor()
await window.keyboard.press("Escape")
await window.getByRole("button", { name: "Simulate" }).click()
await window
  .getByRole("table", { name: "Simulation results" })
  .getByText(/\((allowed|explicitDeny|implicitDeny)\)/)
  .first()
  .waitFor()
await shot("21-iam-user")
await mainNav.getByRole("button", { name: "Roles", exact: true }).click()
await window.getByRole("heading", { name: "IAM roles" }).waitFor()
await window.getByRole("button", { name: "Create role" }).click()
await window.getByRole("dialog").getByLabel("Role name").fill("smoke-role")
await window.getByRole("dialog").getByRole("button", { name: "This account" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-role", exact: true }).waitFor()

console.log("STS: see the caller's account, assume smoke-role")
await mainNav.getByRole("button", { name: "STS", exact: true }).click()
await window.getByRole("heading", { name: "Caller identity" }).waitFor()
await window.getByText("000000000000").first().waitFor()
await window.getByRole("combobox", { name: "Role" }).click()
await window.getByRole("option", { name: "smoke-role" }).click()
await window.getByRole("button", { name: "Assume role" }).click()
await window.getByText("arn:aws:sts::000000000000:assumed-role/smoke-role/slipwork").waitFor()
await shot("22-sts")
// Copying the credentials writes the clipboard; the page still can't read it.
await window.getByRole("button", { name: "Reveal secret access key and session token" }).click()
await window.getByRole("button", { name: "Copy as environment variables" }).click()
await window.getByText("Copied as environment variables").waitFor()
const copied = await app.evaluate(({ clipboard }) => clipboard.readText())
assert.match(copied, /^export AWS_ACCESS_KEY_ID=/m)
assert.match(copied, /^export AWS_SESSION_TOKEN=/m)
const pageRead = await window.evaluate(() =>
  navigator.clipboard.readText().then(
    () => "read",
    () => "refused",
  ),
)
assert.equal(pageRead, "refused")
await window.getByRole("button", { name: "Hide" }).click()

console.log("Cognito: create a pool, an app client and a user, sign in, see the token's claims")
await mainNav.getByRole("button", { name: "Cognito", exact: true }).click()
await window.getByRole("heading", { name: "User pools", exact: true }).waitFor()
await window.getByRole("button", { name: "Create user pool" }).click()
await window.getByLabel("Pool name").fill("smoke-pool")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-pool", exact: true }).waitFor()
await window.getByRole("tab", { name: "App clients" }).click()
await window.getByRole("button", { name: "Create app client" }).click()
await window.getByLabel("App client name").fill("smoke-client")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("dialog").waitFor({ state: "detached" })
await window.getByRole("tab", { name: "Users" }).click()
await window.getByRole("button", { name: "Create user" }).click()
await window.getByRole("dialog").getByLabel("Username").fill("smoke-user")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("button", { name: "Set password for smoke-user" }).click()
await window.getByRole("dialog").getByLabel("New password").fill("Smoke-pass1")
await window.getByRole("dialog").getByRole("button", { name: "Set password" }).click()
await window.getByRole("dialog").waitFor({ state: "detached" })
await window.getByRole("tab", { name: "Sign in" }).click()
const signIn = window.getByRole("tabpanel", { name: "Sign in" })
await signIn.getByLabel("Username").fill("smoke-user")
await signIn.getByLabel("Password").fill("Smoke-pass1")
await signIn.getByRole("button", { name: "Sign in" }).click()
await window.getByRole("heading", { name: "Signed in" }).waitFor()
const claims = window.getByRole("table", { name: "ID token claims" })
await claims.getByRole("cell", { name: "smoke-user", exact: true }).waitFor()
await shot("20-cognito")

console.log("SES: leave the sandbox, verify an address, send from it, see the count")
await mainNav.getByRole("button", { name: "SES", exact: true }).click()
await window.getByRole("heading", { name: "Email identities" }).waitFor()
await mainNav.getByRole("button", { name: "Sending", exact: true }).click()
await window.getByRole("heading", { name: "Sending", exact: true }).waitFor()
await window.getByRole("button", { name: "Request production access" }).click()
await window.getByText("Granted: email may go to any address").waitFor()
await mainNav.getByRole("button", { name: "Identities", exact: true }).click()
await window.getByRole("button", { name: "Create identity" }).click()
await window.getByLabel("Email address or domain").fill("smoke@example.com")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke@example.com", exact: true }).waitFor()
await window.getByText("Verified", { exact: true }).first().waitFor()
await window.getByRole("button", { name: "Send a test email" }).click()
const sendDialog = window.getByRole("dialog")
await sendDialog.getByLabel("To", { exact: true }).fill("someone@example.com")
await sendDialog.getByLabel("Subject").fill("Hello")
await sendDialog.getByLabel("Text body").fill("hello from the smoke test")
await sendDialog.getByRole("button", { name: "Send", exact: true }).click()
await window.getByText(/^Sent message /).waitFor()
await shot("23-ses")
await window.keyboard.press("Escape")
await mainNav.getByRole("button", { name: "Sending", exact: true }).click()
await window.getByText("1 of 200").waitFor()

console.log("ECR: create a repository, push a test image without Docker, save a lifecycle policy")
await mainNav.getByRole("button", { name: "ECR", exact: true }).click()
await window.getByRole("heading", { name: "ECR repositories" }).waitFor()
await window.getByRole("button", { name: "Create repository" }).click()
await window.getByLabel("Repository name").fill("smoke-repo")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-repo", exact: true }).waitFor()
await window.getByRole("button", { name: "Push test image" }).click()
await window.getByText("Pushed a test image as smoke-repo:test").waitFor()
await window.getByRole("table", { name: "Images" }).getByText("test", { exact: true }).waitFor()
await window.getByRole("button", { name: "Save lifecycle policy" }).click()
await window.getByRole("button", { name: "Delete lifecycle policy" }).waitFor()
await shot("24-ecr")

console.log("CloudTrail: find the CreateQueue event for smoke-queue; create a trail and start it")
await mainNav.getByRole("button", { name: "CloudTrail", exact: true }).click()
await window.getByRole("heading", { name: "Event history" }).waitFor()
await window.getByRole("combobox", { name: "Lookup attribute" }).click()
await window.getByRole("option", { name: "Event name" }).click()
await window.getByLabel("Attribute value").fill("CreateQueue")
await window.getByRole("button", { name: "Look up" }).click()
const events = window.getByRole("table", { name: "Events" })
await events
  .getByRole("button", { name: /^Show event CreateQueue/ })
  .first()
  .click()
await events
  .getByText(/smoke-queue/)
  .first()
  .waitFor()
await shot("25-cloudtrail-events")
await mainNav.getByRole("button", { name: "Trails", exact: true }).click()
await window.getByRole("button", { name: "Create trail" }).click()
const trailDialog = window.getByRole("dialog")
await trailDialog.getByLabel("Name", { exact: true }).fill("smoke-trail")
await trailDialog.getByRole("combobox", { name: "S3 bucket" }).click()
await window.getByRole("option", { name: "smoke-bucket" }).click()
await trailDialog.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("button", { name: "Start logging for trail smoke-trail" }).click()
await window.getByRole("button", { name: "Stop logging for trail smoke-trail" }).waitFor()

console.log("Lambda: create smoke-fn from inline Python with a basic role, run a test")
await mainNav.getByRole("button", { name: "Lambda", exact: true }).click()
await window.getByRole("heading", { name: "Lambda functions" }).waitFor()
await window.getByRole("button", { name: "Create function" }).click()
const fnDialog = window.getByRole("dialog")
await fnDialog.getByLabel("Function name").fill("smoke-fn")
await fnDialog.getByRole("button", { name: "Create basic execution role" }).click()
await fnDialog.getByText("slipwork-lambda-role").first().waitFor()
await fnDialog.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-fn", exact: true }).waitFor()
await window.getByRole("button", { name: "Run test" }).click()
await window.getByText("Status 200").waitFor()
await window
  .getByText(/"hello": "world"/)
  .first()
  .waitFor()
await window
  .getByText(/Received event:/)
  .first()
  .waitFor()
await shot("28-lambda")

console.log("API Gateway: create an HTTP API, route GET /hello to smoke-fn, see the curl example")
await mainNav.getByRole("button", { name: "API Gateway", exact: true }).click()
await window.getByRole("heading", { name: "HTTP APIs", exact: true }).waitFor()
await window.getByRole("button", { name: "Create HTTP API" }).click()
await window.getByRole("dialog").getByLabel("Name", { exact: true }).fill("smoke-api")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-api", exact: true }).waitFor()
await window.getByRole("button", { name: "Add integration" }).click()
const integrationDialog = window.getByRole("dialog")
await integrationDialog.getByRole("combobox", { name: "Function" }).click()
await window.getByRole("option", { name: "smoke-fn" }).click()
await integrationDialog.getByRole("button", { name: "Add integration" }).click()
await window.getByText("Added an integration").waitFor()
await window.getByRole("button", { name: "Add route" }).click()
await window.getByRole("dialog").getByLabel("Path").fill("/hello")
await window.getByRole("dialog").getByRole("button", { name: "Save route" }).click()
await window.getByRole("table", { name: "Routes" }).getByText("GET /hello").waitFor()
await window
  .getByText(/curl -k https:\/\/127\.0\.0\.1:\d+\/_aws\/execute-api\/[a-z0-9]+\/hello/)
  .waitFor()
await shot("27-apigateway")

console.log(
  "ACM: request a certificate in smoke.example.com, add its records to Route 53, see it issued",
)
await mainNav.getByRole("button", { name: "ACM", exact: true }).click()
await window.getByRole("heading", { name: "Certificates", exact: true }).waitFor()
await window.getByRole("button", { name: "Request certificate" }).click()
await window.getByLabel("Domain name").fill("www.smoke.example.com")
await window.getByRole("dialog").getByRole("button", { name: "Request", exact: true }).click()
await window.getByRole("heading", { name: "www.smoke.example.com", exact: true }).waitFor()
await window.getByRole("button", { name: "Add the records to Route 53" }).click()
await window.getByText("Issued", { exact: true }).first().waitFor()
await shot("26-acm")

console.log("WAF: create an IP set and a web ACL with a rule blocking it")
await mainNav.getByRole("button", { name: "WAF", exact: true }).click()
await window.getByRole("heading", { name: "Web ACLs", exact: true }).waitFor()
await mainNav.getByRole("button", { name: "IP sets", exact: true }).click()
await window.getByRole("heading", { name: "IP sets", exact: true }).waitFor()
await window.getByRole("button", { name: "Create IP set" }).click()
await window.getByRole("dialog").getByLabel("Name", { exact: true }).fill("smoke-ips")
await window.getByRole("dialog").getByLabel("Addresses").fill("192.0.2.0/24")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("button", { name: "Edit addresses of IP set smoke-ips" }).waitFor()
await mainNav.getByRole("button", { name: "Web ACLs", exact: true }).click()
await window.getByRole("button", { name: "Create web ACL" }).click()
await window.getByRole("dialog").getByLabel("Name", { exact: true }).fill("smoke-acl")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-acl", exact: true }).waitFor()
await window.getByRole("button", { name: "Add rule" }).click()
const ruleDialog = window.getByRole("dialog")
await ruleDialog.getByLabel("Rule name").fill("block-smoke-ips")
await ruleDialog.getByRole("combobox", { name: "IP set" }).click()
await window.getByRole("option", { name: "smoke-ips" }).click()
await ruleDialog.getByRole("button", { name: "Save rule" }).click()
await window.getByRole("dialog").waitFor({ state: "detached" })
await window
  .getByRole("table", { name: "Rules" })
  .getByRole("cell", { name: "block-smoke-ips", exact: true })
  .waitFor()
await shot("31-waf")

console.log(
  "CloudFront: create a distribution in front of smoke-bucket, see it deployed, invalidate /*",
)
await mainNav.getByRole("button", { name: "CloudFront", exact: true }).click()
await window.getByRole("heading", { name: "Distributions", exact: true }).waitFor()
await window.getByRole("button", { name: "Create distribution" }).click()
await window.getByRole("dialog").getByRole("combobox", { name: "Origin bucket" }).click()
await window.getByRole("option", { name: "smoke-bucket" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByText("Deployed", { exact: true }).first().waitFor()
await window
  .getByText(/^127\.0\.0\.1:\d+$/)
  .first()
  .waitFor()
await window.getByRole("button", { name: "Create invalidation" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByText("Created an invalidation for /*").waitFor()
await shot("30-cloudfront")

console.log("KeyValueStore: create a store and a key; a CloudFront Function reads it in a test")
await mainNav.getByRole("button", { name: "KeyValueStore", exact: true }).click()
await window.getByRole("heading", { name: "Key value stores", exact: true }).waitFor()
await window.getByRole("button", { name: "Create key value store" }).click()
await window.getByRole("dialog").getByLabel("Name", { exact: true }).fill("smoke-kvs")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByText("READY", { exact: true }).first().waitFor()
await window.getByRole("button", { name: "smoke-kvs", exact: true }).click()
await window.getByRole("heading", { name: "smoke-kvs", exact: true }).waitFor()
await window.getByRole("button", { name: "Add key" }).click()
await window.getByRole("dialog").getByLabel("Key", { exact: true }).fill("greeting")
await window.getByRole("dialog").getByLabel("Value", { exact: true }).fill("hello")
await window.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click()
await window.getByRole("button", { name: 'Edit key "greeting"' }).waitFor()
await mainNav.getByRole("button", { name: "CloudFront", exact: true }).click()
await mainNav.getByRole("button", { name: "Functions", exact: true }).click()
await window.getByRole("heading", { name: "CloudFront Functions" }).waitFor()
await window.getByRole("button", { name: "Create function" }).click()
const cfDialog = window.getByRole("dialog")
await cfDialog.getByLabel("Function name").fill("smoke-cf-fn")
await cfDialog.getByRole("combobox", { name: "Key value store" }).click()
await window.getByRole("option", { name: "smoke-kvs" }).click()
await cfDialog.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-cf-fn", exact: true }).waitFor()
await window.getByRole("button", { name: "Run test" }).click()
await window.getByText("Succeeded", { exact: true }).waitFor()
await window
  .getByText(/"value": "hello"/)
  .first()
  .waitFor()
await shot("29-cloudfront-function")

console.log("RDS: create a PostgreSQL database with a managed password, see how to connect")
await mainNav.getByRole("button", { name: "RDS", exact: true }).click()
await window.getByRole("heading", { name: "RDS databases" }).waitFor()
await window.getByRole("button", { name: "Create database" }).click()
await window.getByRole("dialog").getByLabel("DB instance identifier").fill("smoke-db")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByText("available", { exact: true }).first().waitFor()
await window.getByRole("button", { name: "smoke-db", exact: true }).click()
await window.getByRole("heading", { name: "smoke-db", exact: true }).waitFor()
await window.getByText(/^psql "host=127\.0\.0\.1 port=\d+ user=postgres/).waitFor()
await window.getByRole("button", { name: "Open the master password secret" }).waitFor()
await shot("32-rds")

console.log(
  "VPC: create a VPC with a subnet, an internet gateway and a default route; a security group rule",
)
await mainNav.getByRole("button", { name: "VPC", exact: true }).click()
await window.getByRole("heading", { name: "VPCs", exact: true }).waitFor()
await window.getByRole("button", { name: "Create VPC" }).click()
await window.getByRole("dialog").getByLabel("Name (optional)").fill("smoke-vpc")
await window.getByRole("dialog").getByLabel("IPv4 CIDR block").fill("10.20.0.0/16")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("button", { name: "Create subnet" }).click()
await window.getByRole("dialog").getByLabel("IPv4 CIDR block").fill("10.20.1.0/24")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("table", { name: "Subnets" }).getByText("10.20.1.0/24").waitFor()
await window.getByRole("tab", { name: "Internet gateways" }).click()
await window.getByRole("button", { name: "Create and attach internet gateway" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Create and attach" }).click()
await window.getByRole("table", { name: "Internet gateways" }).getByText(/^igw-/).first().waitFor()
await window.getByRole("tab", { name: "Route tables" }).click()
const mainTable = window.getByRole("region", { name: /\(main\)$/ })
await mainTable.getByRole("button", { name: "Add route" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Add route" }).click()
await mainTable
  .getByRole("table", { name: /^Routes of rtb-/ })
  .getByText("0.0.0.0/0")
  .waitFor()
await shot("33-vpc")
await mainNav.getByRole("button", { name: "Security groups", exact: true }).click()
await window.getByRole("button", { name: "Create security group" }).click()
const sgDialog = window.getByRole("dialog")
await sgDialog.getByLabel("Name", { exact: true }).fill("smoke-sg")
await sgDialog.getByRole("combobox", { name: "VPC" }).click()
await window.getByRole("option", { name: /^smoke-vpc/ }).click()
await sgDialog.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("button", { name: "Add inbound rule" }).click()
await window.getByRole("dialog").getByLabel("Port or range").fill("443")
await window.getByRole("dialog").getByLabel("Source CIDR block").fill("0.0.0.0/0")
await window.getByRole("dialog").getByRole("button", { name: "Add rule" }).click()
await window.getByRole("table", { name: "Inbound rules" }).getByText("0.0.0.0/0").waitFor()

console.log(
  "CloudFormation: create a stack from the starter template, open its queue, see its outputs",
)
await mainNav.getByRole("button", { name: "CloudFormation", exact: true }).click()
await window.getByRole("heading", { name: "Stacks", exact: true }).waitFor()
await window.getByRole("button", { name: "Create stack" }).click()
const stackDialog = window.getByRole("dialog")
await stackDialog.getByLabel("Stack name").fill("smoke-stack")
await stackDialog.getByRole("button", { name: "Validate" }).click()
await stackDialog.getByText("The template is valid.").waitFor()
// The coverage preview has each resource type's level from the release's catalog.
await stackDialog.getByText("Known issues").first().waitFor()
assert.equal(await stackDialog.getByText("No catalog").count(), 0)
await stackDialog.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-stack", exact: true }).waitFor()
await window.getByText("CREATE_COMPLETE", { exact: true }).first().waitFor()
await window.getByRole("tab", { name: "Outputs" }).click()
await window.getByRole("cell", { name: "QueueUrl", exact: true }).waitFor()
await shot("34-cloudformation")
await window.getByRole("tab", { name: "Resources" }).click()
await window.getByRole("button", { name: /smoke-stack-Queue-/ }).click()
await window.getByRole("heading", { name: /^smoke-stack-Queue-/ }).waitFor()

console.log("the left panel groups services into sections and scrolls within the window")
for (const section of [
  "Compute & API",
  "Data & storage",
  "Edge, network & security",
  "Identity & messaging",
  "Containers & CI",
  "Observability",
]) {
  await mainNav.getByRole("heading", { name: section, exact: true }).waitFor()
}
const panel = await mainNav.evaluate((nav) => {
  const area = nav.parentElement.getBoundingClientRect()
  return { bottom: Math.round(area.bottom), height: innerHeight }
})
assert.ok(
  panel.bottom <= panel.height,
  `the panel ends at ${panel.bottom}, below the window (${panel.height})`,
)
await mainNav.getByRole("button", { name: "CloudFormation", exact: true }).scrollIntoViewIfNeeded()
await shot("35-nav-sections")

console.log("collapse every service in the left panel, then expand SQS again")
await mainNav.getByRole("button", { name: "SQS", exact: true }).click()
const queuesEntry = mainNav.getByRole("button", { name: "Queues", exact: true })
await queuesEntry.waitFor()
await mainNav.getByRole("button", { name: "Collapse SQS" }).click()
await queuesEntry.waitFor({ state: "detached" })
assert.equal(await mainNav.getByRole("button", { name: /^Collapse / }).count(), 0)
await shot("9-nav-collapsed")
await mainNav.getByRole("button", { name: "Expand SQS" }).click()
await queuesEntry.waitFor()

console.log("see the instance's log")
await window.getByRole("button", { name: answering(port) }).click()
await window.getByRole("menuitem", { name: "Manage instances" }).click()
await window
  .getByRole("log")
  .getByText(/slipwork: starting/)
  .waitFor()
await shot("4-instances")

console.log("quit, which stops the instance")
await app.close()
assert.equal(await listening(Number(port)), false, `port ${port} still answers after quitting`)

// Killed outright, Electron can't clean up. The engine sees its stdin close
// and stops the instance it manages anyway.
const killPort = String(Number(port) + 1)
console.log(`start an instance on port ${killPort}, then kill Electron with SIGKILL`)
const killed = await launchApp()
await startInstance(killed.window, killPort)
killed.app.process().kill("SIGKILL")
assert.ok(
  await closesWithin(Number(killPort), 20_000),
  `port ${killPort} still answers 20 s after Electron was killed`,
)

console.log("smoke test passed")

/** Waits until nothing listens on the port, up to ms; returns whether it closed. */
async function closesWithin(portNumber, ms) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (!(await listening(portNumber))) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

/** Whether anything accepts connections on the port. */
function listening(portNumber) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port: portNumber })
    socket.once("connect", () => {
      socket.destroy()
      resolve(true)
    })
    socket.once("error", () => resolve(false))
  })
}
