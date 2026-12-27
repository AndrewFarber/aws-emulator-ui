// Drives the built desktop app end to end against a fresh instance it starts
// itself: Choose services, every custom console's main workflow, the catalog,
// calls, the generic consoles and Deploy. Then it quits and checks the instance
// stopped, and kills a second run's Electron and checks its instance stopped too.
//
// Environment:
//   ELECTRON_PATH          the Electron binary (nixpkgs' electron)
//   EMU_UI_RENDERER_DIR  the built UI
//   SMOKE_PORT             a free port for the instance; the next port must be free too
//   SMOKE_CONTAINER        optional: 1 also starts an instance in a container (Docker),
//                          on the port after next, and checks quitting stops it; its
//                          first start builds the image (it downloads about 300 MB)
//   SMOKE_SCREENSHOTS      optional folder for screenshots, and for electron.log and,
//                          when a step fails, diagnostics.txt (smoke-diagnostics.ts)
//   SMOKE_APP_DIR          optional app folder (default: src/desktop), such as the
//                          packaged app's share/aws-emulator-ui
//
// It runs with a temporary HOME (and XDG_CONFIG_HOME and XDG_CACHE_HOME inside it), so it
// never touches ~/.aws/emulator or the app's own data, such as its enabled services.

import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import https from "node:https"
import { createConnection } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { _electron as electron } from "playwright-core"
import { recordApp, reportApp } from "./smoke-diagnostics.ts"

const appDir = process.env.SMOKE_APP_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..")
const port = process.env.SMOKE_PORT
const screenshots = process.env.SMOKE_SCREENSHOTS
const timeout = 60_000

for (const name of ["ELECTRON_PATH", "EMU_UI_RENDERER_DIR", "SMOKE_PORT"]) {
  assert.ok(process.env[name], `${name} is required`)
}

const home = mkdtempSync(join(tmpdir(), "aws-emulator-ui-smoke-"))
const files = mkdtempSync(join(tmpdir(), "aws-emulator-ui-smoke-files-"))
const upload = join(files, "hello.txt")
const downloaded = join(files, "downloaded.txt")
writeFileSync(upload, "hello from the smoke test\n")
if (screenshots) mkdirSync(screenshots, { recursive: true })

/**
 * Launches the app and returns it with its window and, when there is a
 * screenshots folder, a DevTools session on the window for a failure's report
 * (the app's log goes there too).
 */
async function launchApp(label) {
  const launched = await electron.launch({
    executablePath: process.env.ELECTRON_PATH,
    // On X11, so it draws on Xvfb's display. In a Wayland session Electron would otherwise
    // open on the desktop, where a window covering it stops it drawing and a screenshot
    // then waits forever.
    args: ["--ozone-platform=x11", appDir],
    // Electron keeps its data (local storage too) under XDG_CONFIG_HOME when that is
    // set, so point it into the temporary HOME as well: never the person's own.
    env: {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: join(home, ".config"),
      XDG_CACHE_HOME: join(home, ".cache"),
      WAYLAND_DISPLAY: "",
      // Chromium's own log, on stderr, into electron.log.
      ELECTRON_ENABLE_LOGGING: "1",
    },
    timeout,
  })
  const firstWindow = await launched.firstWindow()
  firstWindow.setDefaultTimeout(timeout)
  const cdp = screenshots ? await recordApp(launched, firstWindow, screenshots, label) : undefined
  await firstWindow.waitForLoadState("domcontentloaded")
  await firstWindow.addStyleTag({ content: instantMotion })
  return { app: launched, window: firstWindow, cdp }
}

// Transitions and animations finish almost at once, so the steps don't wait on
// them: closing a toast alone took 0.85 s of its slide out, 64 times a run. Not
// `none`: a toast then never shows, as it waits for transition events that
// never fire. The app's CSP allows inline styles.
//
// Except a toast's height, which keeps its 150 ms (components/ui/toast.tsx
// transitions transform, opacity and height, in that order): UI SDK
// (@ui-sdk/core 0.1.0-beta.24, toast-api.js's measure) waits for a toast's
// height transitions to finish and then looks again, and a 0.01 ms one could
// still be listed once finished, so it looped forever in microtasks and the
// window froze mid-run, at a different step each time
// (https://github.com/vercel-labs/ui/issues/2443).
const instantMotion = `*, *::before, *::after {
  transition-duration: 0.01ms !important;
  transition-delay: 0s !important;
  animation-duration: 0.01ms !important;
  animation-delay: 0s !important;
}
[data-slot="toast"] {
  transition-duration: 0.01ms, 0.01ms, 150ms !important;
}`

/**
 * How the instance dropdown names an instance that answers: its ID (its port)
 * and release, with no state after them ("9481 · 1.0.1325"; "9481 · 1.0.1325
 * assumed" when its own release has no catalog).
 */
function answering(instancePort) {
  return new RegExp(`^${instancePort} · [\\d.]+( assumed)?$`)
}

/**
 * Starts an instance on the port through the UI, as a process or in a
 * container, and waits until it answers.
 */
async function startInstance(page, instancePort, runsAs = "process") {
  await page.getByRole("button", { name: "Start instance" }).first().click()
  await page.getByLabel("Port").fill(instancePort)
  const runsAsField = page.getByRole("combobox", { name: "Runs as" })
  if (runsAs === "container") {
    await runsAsField.click()
    await page.getByRole("option", { name: "Container (Docker)", exact: true }).click()
  }
  const label = runsAs === "container" ? "Container (Docker)" : "Process"
  assert.equal((await runsAsField.textContent())?.trim(), label)
  await page.getByRole("button", { name: "Start", exact: true }).click()
  // A container's first start builds its image, which takes minutes.
  const waitMs = runsAs === "container" ? 20 * 60_000 : timeout
  await page.getByRole("button", { name: answering(instancePort) }).waitFor({ timeout: waitMs })
}

const { app, window, cdp } = await launchApp("the app")

async function shot(name) {
  if (screenshots) await window.screenshot({ path: join(screenshots, `${name}.png`) })
}

// A failed step throws out of the top level. Before exiting, report on the
// app (smoke-diagnostics.ts: a stuck window takes no screenshot), then save
// what the window showed as failure.png: the steps' own screenshots stop at
// the last step that passed. Once, so a failing screenshot can't call it again.
process.once("uncaughtException", async (error) => {
  console.error(error)
  await reportApp(app, window, cdp, screenshots)
  try {
    await shot("failure")
  } catch (screenshotError) {
    // After the app quits, there is no window to take.
    console.error(`no failure screenshot: ${screenshotError.message}`)
  }
  process.exit(1)
})

// The save dialog is native, so nothing can click it: answer it here.
await app.evaluate(({ dialog }, filePath) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath })
}, downloaded)

await window.getByText("No instance is running").waitFor()
console.log("the window has no menu bar")
assert.equal(await app.evaluate(({ Menu }) => Menu.getApplicationMenu()), null)
console.log("the app ships its window icon, and the top bar shows the icon beside the name")
assert.ok(existsSync(join(appDir, "dist", "window-icon.png")))
// One icon per theme, and only the current theme's shows.
const headerIcon = window.locator("header img").filter({ visible: true })
await headerIcon.waitFor()
// Loaded, under the CSP: a broken image has no natural width.
assert.equal(await headerIcon.evaluate((img) => img.naturalWidth), 64)
const headerIconSource = await headerIcon.getAttribute("src")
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

console.log("with no service enabled, the app opens on Choose services, with no left panel")
const mainNav = window.getByRole("navigation", { name: "Main" })
await window.getByRole("heading", { name: "Choose services", exact: true }).waitFor()
assert.equal(await mainNav.count(), 0)
// The catalog, Active services and Settings (which opens Choose services) are in the top bar.
const topNav = window.getByRole("navigation", { name: "Top" })
await topNav.getByRole("button", { name: "Catalog", exact: true }).waitFor()
const settingsEntry = topNav.getByRole("button", { name: "Settings", exact: true })
assert.equal(await settingsEntry.getAttribute("aria-current"), "page")
await shot("2-no-service-enabled")

console.log("a fresh instance has no active service: its defaults aren't write calls")
const activeEntry = topNav.getByRole("button", { name: "Active services", exact: true })
await activeEntry.click()
assert.equal(await activeEntry.getAttribute("aria-current"), "page")
await window.getByText("No service is active yet.").waitFor()
await settingsEntry.click()
await window.getByRole("heading", { name: "Choose services", exact: true }).waitFor()

console.log("native parts, such as scrollbars, follow the theme")
const scheme = await window.evaluate(() => ({
  dark: document.documentElement.classList.contains("dark"),
  colorScheme: getComputedStyle(document.documentElement).colorScheme,
}))
assert.equal(scheme.colorScheme, scheme.dark ? "dark" : "light")

console.log("the top bar's button toggles the theme, and toggles it back")
const isDark = () => window.evaluate(() => document.documentElement.classList.contains("dark"))
const toggleName = /^Switch to (light|dark) theme$/
await window.getByRole("button", { name: toggleName }).click()
assert.equal(await isDark(), !scheme.dark)
console.log("the top bar's icon follows the theme")
assert.notEqual(await headerIcon.getAttribute("src"), headerIconSource)
assert.equal(await headerIcon.evaluate((img) => img.naturalWidth), 64)
await shot("2-theme-toggled")
await window.getByRole("button", { name: toggleName }).click()
assert.equal(await isDark(), scheme.dark)

// The services the steps below use: each custom console's service, with its
// label and pages in the left panel and its category.
const usedServices = [
  { id: "kinesis", label: "Kinesis", category: "Analytics", pages: ["Data streams"] },
  { id: "s3", label: "S3", category: "Storage", pages: ["Buckets"] },
  { id: "sqs", label: "SQS", category: "Application Integration", pages: ["Queues"] },
  {
    id: "sns",
    label: "SNS",
    category: "Application Integration",
    pages: ["Topics", "Subscriptions"],
  },
  {
    id: "secretsmanager",
    label: "Secrets Manager",
    category: "Security, Identity, & Compliance",
    pages: ["Secrets"],
  },
  { id: "ssm", label: "SSM", category: "Management & Governance", pages: ["Parameters"] },
  {
    id: "kms",
    label: "KMS",
    category: "Security, Identity, & Compliance",
    pages: ["Keys", "Encrypt and decrypt"],
  },
  {
    id: "scheduler",
    label: "Scheduler",
    category: "Application Integration",
    pages: ["Schedules", "Schedule groups"],
  },
  {
    id: "sfn",
    label: "Step Functions",
    category: "Application Integration",
    pages: ["State machines"],
  },
  {
    id: "eventbridge",
    label: "EventBridge",
    category: "Application Integration",
    pages: ["Event buses"],
  },
  {
    id: "cloudwatchlogs",
    label: "CloudWatch Logs",
    category: "Management & Governance",
    pages: ["Log groups"],
  },
  {
    id: "xray",
    label: "X-Ray",
    category: "Developer Tools",
    pages: ["Traces", "Groups", "Sampling rules"],
  },
  {
    id: "cloudwatch",
    label: "CloudWatch",
    category: "Management & Governance",
    pages: ["Alarms", "Metrics"],
  },
  {
    id: "route53",
    label: "Route 53",
    category: "Networking & Content Delivery",
    pages: ["Hosted zones"],
  },
  {
    id: "iam",
    label: "IAM",
    category: "Security, Identity, & Compliance",
    pages: ["Users", "Roles", "Policies"],
  },
  {
    id: "sts",
    label: "STS",
    category: "Security, Identity, & Compliance",
    pages: ["Caller identity"],
  },
  {
    id: "cognitoidentityprovider",
    label: "Cognito",
    category: "Security, Identity, & Compliance",
    pages: ["User pools"],
  },
  {
    id: "sesv2",
    label: "SES",
    category: "Business Applications",
    pages: ["Identities", "Sending", "Templates", "Configuration sets"],
  },
  { id: "ecr", label: "ECR", category: "Containers", pages: ["Repositories"] },
  { id: "eks", label: "EKS", category: "Containers", pages: ["Clusters"] },
  { id: "ecs", label: "ECS", category: "Containers", pages: ["Clusters", "Task definitions"] },
  {
    id: "cloudtrail",
    label: "CloudTrail",
    category: "Management & Governance",
    pages: ["Event history", "Trails"],
  },
  { id: "lambda", label: "Lambda", category: "Compute", pages: ["Functions"] },
  {
    id: "apigateway",
    label: "API Gateway REST",
    category: "Networking & Content Delivery",
    pages: ["REST APIs", "API keys"],
  },
  {
    id: "apigatewayv2",
    label: "API Gateway",
    category: "Networking & Content Delivery",
    pages: ["HTTP APIs"],
  },
  {
    id: "acm",
    label: "ACM",
    category: "Security, Identity, & Compliance",
    pages: ["Certificates"],
  },
  {
    id: "wafv2",
    label: "WAF",
    category: "Security, Identity, & Compliance",
    pages: ["Web ACLs", "IP sets"],
  },
  {
    id: "cloudfront",
    label: "CloudFront",
    category: "Networking & Content Delivery",
    pages: ["Distributions", "Functions"],
  },
  {
    id: "cloudfrontkeyvaluestore",
    label: "KeyValueStore",
    category: "Networking & Content Delivery",
    pages: ["Key value stores"],
  },
  { id: "rds", label: "RDS", category: "Database", pages: ["Databases"] },
  { id: "dynamodb", label: "DynamoDB", category: "Database", pages: ["Tables", "PartiQL editor"] },
  { id: "ec2", label: "VPC", category: "Compute", pages: ["VPCs", "Security groups"] },
  {
    id: "elasticloadbalancingv2",
    label: "ELB",
    category: "Compute",
    pages: ["Load balancers", "Target groups"],
  },
  {
    id: "cloudformation",
    label: "CloudFormation",
    category: "Management & Governance",
    pages: ["Stacks", "Deploy"],
  },
]
// Their categories, in the protocol's order.
const usedCategories = [
  "Analytics",
  "Application Integration",
  "Business Applications",
  "Compute",
  "Containers",
  "Database",
  "Developer Tools",
  "Management & Governance",
  "Networking & Content Delivery",
  "Security, Identity, & Compliance",
  "Storage",
]

console.log("enable the services the steps below use: search for each and tick it")
const findService = window.getByLabel("Find a service")
for (const [i, service] of usedServices.entries()) {
  await findService.fill(service.id)
  const row = window
    .getByRole("row")
    .filter({ has: window.getByRole("cell", { name: service.id, exact: true }) })
  const box = row.getByRole("checkbox")
  await box.click()
  assert.equal(await box.getAttribute("aria-checked"), "true", `${service.id} isn't enabled`)
  await window.getByText(new RegExp(`^${i + 1} of \\d+ services enabled$`)).waitFor()
  if (i === 0) {
    await shot("2-services-search")
    // The left panel appears with it at once, holding services only.
    await mainNav
      .getByRole("region", { name: service.category })
      .getByRole("button", { name: service.label, exact: true })
      .waitFor()
    assert.equal(await mainNav.getByRole("button", { name: "Catalog", exact: true }).count(), 0)
    assert.equal(await mainNav.getByRole("button", { name: "Choose services" }).count(), 0)
  }
}
await findService.fill("")
await shot("2-services")

console.log("order the services by a column, then flip it")
const storageTable = window.getByRole("table", { name: "Storage services" })
const idHeader = storageTable.getByRole("columnheader", { name: "ID" })
const firstStorageId = () => storageTable.getByRole("row").nth(1).getByRole("cell").nth(1)
await idHeader.getByRole("button").click()
assert.equal(await idHeader.getAttribute("aria-sort"), "ascending")
const firstAscending = await firstStorageId().textContent()
await idHeader.getByRole("button").click()
assert.equal(await idHeader.getAttribute("aria-sort"), "descending")
assert.notEqual(await firstStorageId().textContent(), firstAscending)
await shot("2-services-sorted")
const nameHeader = storageTable.getByRole("columnheader", { name: "Service" })
await nameHeader.getByRole("button").click()
assert.equal(await nameHeader.getAttribute("aria-sort"), "ascending")
assert.equal(await idHeader.getAttribute("aria-sort"), null)
// Back to the top, where the steps below start.
await window.evaluate(() => window.scrollTo(0, 0))

console.log("Only enabled shows just the enabled services, then every service again")
const onlyEnabled = window.getByRole("switch", { name: "Only enabled services" })
// Athena isn't one of the services the steps use, so it isn't enabled.
const athena = window.getByRole("cell", { name: "athena", exact: true })
await onlyEnabled.click()
await athena.waitFor({ state: "detached" })
assert.equal(await window.getByRole("checkbox").count(), usedServices.length)
await shot("2-services-only-enabled")
await onlyEnabled.click()
await athena.waitFor()

console.log("a category shows only its own services, then every category again")
const categoryFilter = window.getByRole("combobox", { name: "Category" })
const storageServices = window.getByRole("table", { name: "Storage services" })
await categoryFilter.click()
await window.getByRole("option", { name: "Analytics", exact: true }).click()
await storageServices.waitFor({ state: "detached" })
await athena.waitFor()
await shot("2-services-category")
await categoryFilter.click()
await window.getByRole("option", { name: "All categories", exact: true }).click()
await storageServices.waitFor()

console.log("the left panel lists them under their categories, each with its pages")
const panelHeadings = await mainNav.getByRole("heading").allTextContents()
assert.deepEqual(panelHeadings, usedCategories)
for (const service of usedServices) {
  const category = mainNav.getByRole("region", { name: service.category })
  await category.getByRole("button", { name: service.label, exact: true }).waitFor()
  await mainNav.getByRole("button", { name: `Expand ${service.label}`, exact: true }).click()
  const pages = mainNav.locator(`#nav-${service.id}-pages`).getByRole("button")
  // A service with a custom console reaches its generic console through Operations.
  assert.deepEqual(await pages.allTextContents(), ["Operations", ...service.pages])
  await mainNav.getByRole("button", { name: `Collapse ${service.label}`, exact: true }).click()
}
await shot("2-nav-enabled")

console.log("open S3's buckets from the left panel")
await mainNav.getByRole("button", { name: "S3", exact: true }).click()
await window.getByRole("heading", { name: "S3 buckets" }).waitFor()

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
await window.getByRole("main").getByRole("button", { name: "Settings", exact: true }).click()
const settingsNav = window.getByRole("navigation", { name: "Settings" })
// Toasts stack at the bottom right, where a long setting's Save button ends up. Their timers
// pause while the window is inactive (always, under Xvfb) or the pointer is over them, so they
// never leave on their own here: close them all before each setting.
const toasts = window.getByRole("region", { name: "Notifications" }).locator('[data-slot="toast"]')
// instantMotion leaves a toast's height transition at its own 150 ms: see there.
assert.match(
  await toasts.first().evaluate((toast) => getComputedStyle(toast).transitionDuration),
  /, 0\.15s$/,
)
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

console.log("S3: type an object, see it in the panel, tag it, restore a version, presign it")
// Versioning is on from the settings step, so a second put makes a second version.
async function newObject(name, body) {
  await closeAllToasts()
  await window.getByRole("button", { name: "New object" }).click()
  const dialog = window.getByRole("dialog")
  await dialog.getByLabel("Name").fill(name)
  await dialog.getByLabel("Body").fill(body)
  await dialog.getByRole("button", { name: "Create", exact: true }).click()
  await dialog.waitFor({ state: "detached" })
}
await newObject("seed/order.json", '{"order":42}')
const objectPanel = window.getByRole("complementary", { name: "Object seed/order.json" })
const preview = objectPanel.getByRole("region", { name: "Preview" })
await preview.getByText('"order": 42').waitFor()
await objectPanel.getByRole("tab", { name: "Details" }).click()
await objectPanel.getByText("application/json", { exact: true }).waitFor()
await closeAllToasts()
await objectPanel.getByRole("button", { name: "Copy the S3 URI" }).click()
await window.getByText("Copied the S3 URI").waitFor()
await objectPanel.getByRole("tab", { name: "Tags" }).click()
await objectPanel.getByRole("button", { name: "Add tag" }).click()
await objectPanel.getByLabel("tag 1 key").fill("env")
await objectPanel.getByLabel("tag 1 value").fill("dev")
await objectPanel.getByRole("button", { name: "Save tags" }).click()
await window.getByText("Saved the tags of seed/order.json").waitFor()
await newObject("seed/order.json", '{"order":43}')
await objectPanel.getByRole("tab", { name: "Preview" }).click()
await preview.getByText('"order": 43').waitFor()
await objectPanel.getByRole("tab", { name: "Versions" }).click()
const versionRows = objectPanel.getByRole("table", { name: "Versions" }).getByRole("row")
await versionRows.nth(2).waitFor()
await closeAllToasts()
await objectPanel.getByRole("button", { name: "Restore" }).click()
await window.getByText(/^Restored seed\/order\.json/).waitFor()
await objectPanel.getByRole("tab", { name: "Preview" }).click()
await preview.getByText('"order": 42').waitFor()
// Only the chosen tab's panel shows.
await objectPanel.getByRole("table", { name: "Versions" }).waitFor({ state: "detached" })
await shot("4-s3-object-panel")

await closeAllToasts()
await objectPanel.getByRole("button", { name: "Presigned URL" }).click()
const presignDialog = window.getByRole("dialog")
await presignDialog.getByRole("button", { name: "Make URL" }).click()
const presigned = await presignDialog.getByLabel("Presigned URL", { exact: true }).inputValue()
assert.match(presigned, /X-Amz-Signature=/)
// The URL works with no keys at all; the instance's certificate is its own, hence no check.
const fetched = await new Promise((resolve, reject) => {
  https
    .get(presigned, { rejectUnauthorized: false }, (response) => {
      let body = ""
      response.on("data", (chunk) => {
        body += chunk
      })
      response.on("end", () => resolve({ status: response.statusCode, body }))
    })
    .on("error", reject)
})
assert.deepEqual(fetched, { status: 200, body: '{"order":42}' })
await window.keyboard.press("Escape")
await presignDialog.waitFor({ state: "detached" })

console.log("S3: rename the object, go to its prefix, pick everything and delete it")
await closeAllToasts()
await objectPanel.getByRole("button", { name: "Rename", exact: true }).click()
const renameDialog = window.getByRole("dialog")
await renameDialog.getByLabel("Key").fill("seed/renamed.json")
await renameDialog.getByRole("button", { name: "Rename", exact: true }).click()
await window.getByRole("complementary", { name: "Object seed/renamed.json" }).waitFor()
await window.getByLabel("Prefix", { exact: true }).fill("seed")
await window.getByRole("button", { name: "Go", exact: true }).click()
await window.getByRole("heading", { name: "s3://smoke-bucket/seed/" }).waitFor()
const objectsTable = window.getByRole("table", { name: "Objects" })
await objectsTable.getByRole("cell", { name: "renamed.json", exact: true }).waitFor()
assert.equal(await objectsTable.getByRole("cell", { name: "order.json", exact: true }).count(), 0)
await objectsTable.getByRole("checkbox", { name: "Pick all" }).click()
await closeAllToasts()
await window.getByRole("button", { name: "Delete 1 picked" }).click()
await window.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
await window.getByText("Nothing under this prefix").waitFor()

console.log("S3: show versions: the deleted objects' versions and delete markers stay")
await window.getByRole("switch", { name: "Show versions" }).click()
const versionsTable = window.getByRole("table", { name: "Versions under the prefix" })
await versionsTable.getByRole("row", { name: /renamed\.json.*Delete marker/ }).waitFor()
await versionsTable.getByRole("row", { name: /order\.json.*Delete marker/ }).waitFor()
await shot("4-s3-versions")
await window.getByRole("switch", { name: "Show versions" }).click()

console.log("S3: empty the bucket, typing its name")
await breadcrumb.getByRole("button", { name: "S3", exact: true }).click()
await closeAllToasts()
await window.getByRole("button", { name: 'Empty bucket "smoke-bucket"' }).click()
const emptyDialog = window.getByRole("dialog")
const emptyButton = emptyDialog.getByRole("button", { name: "Empty", exact: true })
assert.equal(await emptyButton.isDisabled(), true)
await emptyDialog.getByLabel("Type the bucket's name to confirm").fill("smoke-bucket")
await emptyButton.click()
await window.getByText('Emptied "smoke-bucket"').waitFor()
await window.getByRole("button", { name: "smoke-bucket", exact: true }).click()
await window.getByRole("switch", { name: "Show versions" }).click()
await window.getByText("No versions under this prefix.").waitFor()
await window.getByRole("switch", { name: "Show versions" }).click()
await window.getByText("This bucket is empty").waitFor()

console.log("see what the release covers")
const catalogEntry = topNav.getByRole("button", { name: "Catalog", exact: true })
await catalogEntry.click()
// Each service is a card: a link to its operations, named by its name first.
const serviceCard = (name) => window.getByRole("link", { name: new RegExp(`^${name}`) })
const s3Card = serviceCard("Amazon Simple Storage Service")
await s3Card.getByText("112 implemented", { exact: false }).waitFor()
await s3Card.getByText("3 not implemented", { exact: true }).waitFor()
const sqsCard = serviceCard("Amazon Simple Queue Service")
await sqsCard.getByText("0 not implemented", { exact: true }).waitFor()
// Every release AWS Emulator UI has a catalog for, the instance's among them.
await window.getByText(/AWS Emulator UI has (a catalog|catalogs) for AWS Emulator .*\d/).waitFor()
await shot("6-catalog")

console.log("a pause on a card shows the service's documentation")
await sqsCard.hover()
const docsCard = window.getByText("Welcome to the Amazon SQS API Reference.", { exact: false })
await docsCard.waitFor()
await shot("6-catalog-docs")
await window.mouse.move(0, 0)
await docsCard.waitFor({ state: "hidden" })

console.log("find a service in the catalog by name or ID")
const catalogSearch = window.getByRole("textbox", { name: "Find a service" })
await catalogSearch.fill("Queue Serv")
await s3Card.waitFor({ state: "detached" })
await sqsCard.waitFor()
await catalogSearch.fill("cognitoidentityprovider")
await serviceCard("Amazon Cognito Identity Provider").waitFor()
// One category, holding one card (the breadcrumb is a list too, so count only the category's).
assert.equal(await window.getByRole("main").getByRole("heading", { level: 2 }).count(), 1)
const identityCategory = window.getByRole("region", {
  name: "Security, Identity, & Compliance",
  exact: true,
})
assert.equal(await identityCategory.getByRole("listitem").count(), 1)
await shot("6-catalog-search")
await catalogSearch.fill("no such service")
await window.getByText("No service matches.", { exact: true }).waitFor()
await catalogSearch.fill("")
await s3Card.waitFor()

console.log("a category shows only its own services in the catalog")
const catalogCategory = window.getByRole("combobox", { name: "Category" })
await catalogCategory.click()
await window.getByRole("option", { name: "Storage", exact: true }).click()
await sqsCard.waitFor({ state: "detached" })
await s3Card.waitFor()
assert.equal(await window.getByRole("main").getByRole("heading", { level: 2 }).count(), 1)
await shot("6-catalog-category")
await catalogCategory.click()
await window.getByRole("option", { name: "All categories", exact: true }).click()
await sqsCard.waitFor()

console.log("rule 12: a service that isn't enabled stays in the catalog, with its consoles")
const athenaCard = window
  .getByRole("link")
  .filter({ has: window.getByText("athena", { exact: true }) })
await athenaCard.waitFor()
assert.equal(await mainNav.getByRole("button", { name: /Athena/ }).count(), 0)
await athenaCard.click()
await window.getByText("Choose an operation", { exact: true }).waitFor()
// It isn't in the panel, so its pages count as the catalog's.
assert.equal(await catalogEntry.getAttribute("aria-current"), "page")
await window.getByRole("button", { name: "Open the generic console" }).click()
await window.getByRole("heading", { name: "athena console" }).waitFor()
assert.equal(await catalogEntry.getAttribute("aria-current"), "page")
await catalogEntry.click()

console.log("tag the bucket through a form built from the operation's input")
await s3Card.click()
// S3 has a custom console, so the panel shows its operations under S3, not Catalog.
const operationsEntry = mainNav.getByRole("button", { name: "Operations", exact: true })
await operationsEntry.waitFor()
assert.equal(await operationsEntry.getAttribute("aria-current"), "page")
await window.getByText("Choose an operation", { exact: true }).waitFor()
await shot("6-operations")

console.log("filter the operations by coverage, then by a name nothing has")
await window.getByRole("combobox", { name: "Coverage" }).click()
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
// One the catalog lists as not implemented, whose input is a single string
// (S3's stubs check their whole request body first).
await catalogEntry.click()
await serviceCard("AWS Key Management Service").click()
await window.getByText("Choose an operation", { exact: true }).waitFor()
await chooseOperation("DeleteCustomKeyStore")
await window.getByText("Not implemented", { exact: true }).first().waitFor()
await window.getByLabel("CustomKeyStoreId", { exact: true }).fill("cks-1234567890abcdef0")
// A Delete* operation, so the app asks first.
await window.getByRole("button", { name: "Call DeleteCustomKeyStore" }).click()
const confirmCall = window.getByRole("alertdialog")
await confirmCall.getByRole("button", { name: "Call DeleteCustomKeyStore" }).click()
await window.getByText("The instance doesn't implement this (501)").waitFor()
// The message names the release, since people may run any.
await window
  .getByText(/AWS Emulator [\d.]+ doesn't implement kms DeleteCustomKeyStore/)
  .first()
  .waitFor()
if (await confirmCall.isVisible()) await window.keyboard.press("Escape")
await confirmCall.waitFor({ state: "hidden" })

console.log("SQS: create a queue, send a message with an attribute, show it (it stays available)")
await mainNav.getByRole("button", { name: "SQS", exact: true }).click()
await window.getByRole("heading", { name: "SQS queues" }).waitFor()
await window.getByRole("button", { name: "Create queue" }).click()
await window.getByLabel("Queue name").fill("smoke-queue")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-queue", exact: true }).waitFor()
await window.getByRole("button", { name: "Send message" }).click()
const queueSendDialog = window.getByRole("dialog")
await queueSendDialog.getByLabel("Body").fill("hello from the smoke test")
await queueSendDialog.getByRole("button", { name: "Add attribute" }).click()
await queueSendDialog.getByLabel("Attribute 1 name").fill("source")
await queueSendDialog.getByLabel("Attribute 1 value").fill("smoke")
await queueSendDialog.getByRole("button", { name: "Send", exact: true }).click()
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
// The message whole, beside the list: its body and its message attribute, apart.
await receivedList.getByRole("button", { name: /^Open message / }).click()
const messagePanel = window.getByRole("complementary", { name: /^Message / })
await messagePanel.getByRole("region", { name: "Message attributes" }).getByText("smoke").waitFor()
await messagePanel.getByText("Receive count").waitFor()
await shot("8-sqs")
await receivedList.getByRole("button", { name: /^Delete message / }).click()
await window.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
await receivedList.getByText("hello from the smoke test").waitFor({ state: "detached" })
await messagePanel.waitFor({ state: "detached" })

console.log("SQS: give the queue a dead-letter queue and a tag; the dead-letter queue lists it")
const sqsCrumb = window.getByRole("main").getByRole("button", { name: "SQS", exact: true })
await sqsCrumb.click()
await window.getByRole("button", { name: "Create queue" }).click()
await window.getByLabel("Queue name").fill("smoke-dlq")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-dlq", exact: true }).waitFor()
await sqsCrumb.click()
await window.getByRole("button", { name: "smoke-queue", exact: true }).click()
await window.getByRole("heading", { name: "smoke-queue", exact: true }).waitFor()
await window.getByRole("button", { name: "Edit settings" }).click()
await window.getByRole("dialog").getByRole("combobox", { name: "Dead-letter queue" }).click()
await window.getByRole("option", { name: "smoke-dlq" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click()
await window.getByText("Saved the settings of smoke-queue").waitFor()
await window.getByRole("tab", { name: "Settings" }).click()
await window
  .getByRole("tabpanel", { name: "Settings" })
  .getByRole("button", { name: "smoke-dlq", exact: true })
  .waitFor()
await shot("8-sqs-settings")
// Each read counts as a receive, so Messages now warns that showing can move messages.
await window.getByRole("tab", { name: "Messages" }).click()
await window.getByText("Reading here can move messages to the dead-letter queue").waitFor()
await window.getByRole("tab", { name: "Tags" }).click()
const queueTagsPanel = window.getByRole("tabpanel", { name: "Tags" })
await queueTagsPanel.getByRole("button", { name: "Add tag" }).click()
await queueTagsPanel.getByLabel("tag 1 key").fill("team")
await queueTagsPanel.getByLabel("tag 1 value").fill("smoke")
await queueTagsPanel.getByRole("button", { name: "Save tags" }).click()
await window.getByText("Saved the tags of smoke-queue").waitFor()
await window.getByRole("tab", { name: "Dead-letter queue" }).click()
await window
  .getByRole("tabpanel", { name: "Dead-letter queue" })
  .getByRole("button", { name: "smoke-dlq", exact: true })
  .click()
await window.getByRole("heading", { name: "smoke-dlq", exact: true }).waitFor()
await window.getByRole("tab", { name: "Dead-letter queue" }).click()
await window
  .getByRole("list", { name: "Source queues" })
  .getByRole("button", { name: "smoke-queue", exact: true })
  .waitFor()
await window.getByRole("button", { name: "Redrive" }).waitFor()
await shot("8-sqs-dead-letter")
// The list shows counts for every queue, and which queues are dead-letter queues.
await sqsCrumb.click()
await window
  .getByRole("table", { name: "Queues" })
  .getByRole("row", { name: /^smoke-dlq/ })
  .getByText("for smoke-queue")
  .waitFor()
await shot("8-sqs-queues")

console.log("regions: a queue made in eu-west-1 is listed only there; IAM says it's global")
async function chooseRegion(from, to) {
  await window.getByRole("button", { name: `Region: ${from}`, exact: true }).click()
  // The run folder's region says so after its name.
  await window.getByRole("menuitemradio", { name: new RegExp(`^${to}( |$)`) }).click()
  await window.getByRole("button", { name: `Region: ${to}`, exact: true }).waitFor()
}
const queuesTable = window.getByRole("table", { name: "Queues" })
await chooseRegion("us-east-1", "eu-west-1")
await window.getByText("No queues yet").waitFor()
await window.getByRole("button", { name: "Create queue" }).first().click()
await window.getByLabel("Queue name").fill("smoke-eu-queue")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-eu-queue", exact: true }).waitFor()
await sqsCrumb.click()
await queuesTable.getByRole("row", { name: /^smoke-eu-queue/ }).waitFor()
assert.equal(await queuesTable.getByRole("row", { name: /^smoke-queue/ }).count(), 0)
await mainNav.getByRole("button", { name: "IAM", exact: true }).click()
await window.getByText("IAM is global: calls go to us-east-1, not eu-west-1").waitFor()
await shot("8-regions-global")
await mainNav.getByRole("button", { name: "SQS", exact: true }).click()
await queuesTable.getByRole("row", { name: /^smoke-eu-queue/ }).waitFor()
await chooseRegion("eu-west-1", "us-east-1")
await queuesTable.getByRole("row", { name: /^smoke-queue/ }).waitFor()
assert.equal(await queuesTable.getByRole("row", { name: /^smoke-eu-queue/ }).count(), 0)
await shot("8-regions-back")

console.log("a service collapsed on its own page opens out again when its name is clicked")
await mainNav.getByRole("button", { name: "Collapse SQS", exact: true }).click()
await mainNav.getByRole("button", { name: "SQS", exact: true }).click()
await mainNav.getByRole("button", { name: "Collapse SQS", exact: true }).waitFor()

console.log("SQS's generic console shows a queue it creates at once, then deletes it")
await mainNav
  .locator("#nav-sqs-pages")
  .getByRole("button", { name: "Operations", exact: true })
  .click()
await window.getByRole("button", { name: "Open the generic console" }).click()
await window.getByRole("heading", { name: "SQS console" }).waitFor()
await window
  .getByRole("navigation", { name: "Things" })
  .getByRole("button", { name: "Queue", exact: true })
  .click()
const consoleQueues = window.getByRole("table", { name: "Queue items" })
await consoleQueues.getByText(/\/smoke-queue$/).waitFor()
await window.getByRole("button", { name: "Create (CreateQueue)" }).click()
await window.getByLabel("QueueName", { exact: true }).fill("smoke-console-queue")
await window.getByRole("button", { name: "Call CreateQueue" }).click()
// The table reads again by itself; nobody leaves the page.
const consoleQueue = consoleQueues.getByRole("row", { name: /smoke-console-queue/ })
await consoleQueue.waitFor()
// The SQS pages' toasts never leave on their own here, and cover the row's Delete button.
await closeAllToasts()
await consoleQueue.getByRole("button", { name: /^Delete / }).click()
await window.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
await consoleQueue.waitFor({ state: "detached" })
await shot("8-sqs-generic-console")

console.log(
  "SNS: create a topic, subscribe the queue with a filter policy, publish, see where it went",
)
await mainNav.getByRole("button", { name: "SNS", exact: true }).click()
await window.getByRole("heading", { name: "SNS topics" }).waitFor()
await window.getByRole("button", { name: "Create topic" }).click()
await window.getByLabel("Topic name").fill("smoke-topic")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-topic", exact: true }).waitFor()
await window.getByRole("button", { name: "Subscribe", exact: true }).click()
await window.getByRole("combobox", { name: "Queue" }).click()
await window.getByRole("option", { name: "smoke-queue" }).click()
await window.getByRole("dialog").getByLabel("Filter policy (optional)").fill('{"kind": ["paid"]}')
await window.getByRole("dialog").getByRole("button", { name: "Subscribe", exact: true }).click()
const snsSubscriptions = window.getByRole("table", { name: "Subscriptions" })
await snsSubscriptions.getByText("sqs").waitFor()
// The release may store the policy compacted, so match either spacing.
await snsSubscriptions
  .getByText(/"kind": ?\["paid"\]/)
  .first()
  .waitFor()
await window.getByRole("button", { name: "Publish", exact: true }).click()
await window.getByLabel("Message", { exact: true }).fill("hello through SNS")
await window.getByRole("button", { name: "Add attribute" }).click()
await window.getByLabel("Attribute 1 name").fill("kind")
await window.getByLabel("Attribute 1 value").fill("paid")
await window.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click()
await window.getByText("Published a message").waitFor()
// The subscription's filter policy matches the attribute, so the queue got it.
await window
  .getByRole("status", { name: "Where it went" })
  .getByText("delivered to the queue:")
  .waitFor()
await shot("10-sns")
await window.keyboard.press("Escape")
// Clear the filter again: later steps (a CloudWatch alarm) send without the attribute.
await window.getByRole("button", { name: "Edit the subscription for smoke-queue" }).click()
await window.getByRole("dialog").getByLabel("Filter policy", { exact: true }).fill("")
await window.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click()
await window.getByRole("dialog").waitFor({ state: "detached" })
await snsSubscriptions.getByText("every message").waitFor()
await mainNav.getByRole("button", { name: "Subscriptions", exact: true }).click()
await window.getByRole("heading", { name: "SNS subscriptions" }).waitFor()
await window
  .getByRole("table", { name: "SNS subscriptions" })
  .getByRole("button", { name: "smoke-queue", exact: true })
  .waitFor()
await mainNav.getByRole("button", { name: "SQS", exact: true }).click()
await window.getByRole("button", { name: "smoke-queue", exact: true }).click()
await window.getByRole("button", { name: "Show messages" }).click()
await receivedList.getByText(/hello through SNS/).waitFor()

console.log("Secrets Manager: create, reveal, copy, edit one field, go back, delete, restore")
await mainNav.getByRole("button", { name: "Secrets Manager", exact: true }).click()
await window.getByRole("heading", { name: "Secrets", exact: true }).waitFor()
await window.getByRole("button", { name: "Create secret" }).click()
const createSecret = window.getByRole("dialog", { name: "Create secret" })
await createSecret.getByLabel("Name", { exact: true }).fill("smoke/secret")
await createSecret.getByLabel("Description (optional)").fill("Smoke test credentials")
await createSecret.getByRole("tab", { name: "Key/value pairs" }).click()
await createSecret.getByLabel("Key 1").fill("token")
await createSecret.getByLabel("Value 1").fill("s3cr3t-smoke")
await createSecret.getByRole("button", { name: "Add pair" }).click()
await createSecret.getByLabel("Key 2").fill("password")
// GetRandomPassword fills one field; 32 characters by default.
await createSecret.getByRole("button", { name: 'Generate a password for "password"' }).click()
const generatePassword = window.getByRole("dialog", { name: "Generate password" })
await generatePassword.getByRole("button", { name: "Generate", exact: true }).click()
await generatePassword.waitFor({ state: "hidden" })
const generated = await createSecret.getByLabel("Value 2").inputValue()
assert.equal(generated.length, 32)
await createSecret.getByRole("button", { name: "Add tag" }).click()
await createSecret.getByLabel("tag 1 key").fill("env")
await createSecret.getByLabel("tag 1 value").fill("smoke")
await createSecret.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke/secret", exact: true }).waitFor()
// The value stays hidden until revealed; then each field shows with its own copy button.
assert.equal(await window.getByText("s3cr3t-smoke").count(), 0)
await window.getByRole("button", { name: "Reveal value" }).click()
const secretValue = window.getByRole("table", { name: "Secret value" })
await secretValue.getByText("s3cr3t-smoke", { exact: true }).waitFor()
await secretValue.getByText(generated, { exact: true }).waitFor()
// Copying one field puts that field's value alone on the clipboard, only on a press.
await window.getByRole("button", { name: "Copy the value of password" }).click()
await window.getByText("Copied the value of password").waitFor()
assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), generated)
await window.getByRole("button", { name: "Copy the reference to password" }).click()
await window.getByText("Copied the reference to password").waitFor()
assert.equal(
  await app.evaluate(({ clipboard }) => clipboard.readText()),
  "{{resolve:secretsmanager:smoke/secret:SecretString:password}}",
)
await window.getByText("Smoke test credentials").waitFor()
await shot("11-secret")
// Edit value starts from the current value, so one field changes and the other stays.
await window.getByRole("button", { name: "Edit value" }).click()
const editValue = window.getByRole("dialog", { name: "Edit the value of smoke/secret" })
assert.equal(await editValue.getByLabel("Value 1").inputValue(), "s3cr3t-smoke")
assert.equal(await editValue.getByLabel("Value 2").inputValue(), generated)
await editValue.getByLabel("Value 1").fill("s3cr3t-smoke-2")
await editValue.getByRole("button", { name: "Save", exact: true }).click()
await window.getByText("Stored a new value for smoke/secret").waitFor()
await window.getByRole("button", { name: "Reveal value" }).click()
await secretValue.getByText("s3cr3t-smoke-2", { exact: true }).waitFor()
await secretValue.getByText(generated, { exact: true }).waitFor()
// Going back: the first version becomes current again.
await window.getByRole("button", { name: "Hide value" }).click()
await window.getByRole("button", { name: /^Make version .+ current$/ }).click()
await window.getByRole("alertdialog").getByRole("button", { name: "Make current" }).click()
await window.getByText(/^Version .+ is now current$/).waitFor()
await window.getByRole("button", { name: "Reveal value" }).click()
await secretValue.getByText("s3cr3t-smoke", { exact: true }).waitFor()
// Delete keeps a recovery window by default, and Restore brings the secret back.
await window.getByRole("button", { name: "Delete", exact: true }).click()
await window.getByRole("alertdialog").getByRole("button", { name: "Schedule deletion" }).click()
await window.getByText("Scheduled for deletion", { exact: true }).waitFor()
await window.getByRole("button", { name: "Restore smoke/secret" }).click()
await window.getByRole("button", { name: "Reveal value" }).waitFor()
// The list finds it by words in its name and tags; Delete now frees the name at once.
await mainNav.getByRole("button", { name: "Secrets Manager", exact: true }).click()
await window.getByRole("heading", { name: "Secrets", exact: true }).waitFor()
await window.getByLabel("Search secrets").fill("no such secret")
await window.getByText(/^No secret matches/).waitFor()
await window.getByLabel("Search secrets").fill("smoke secret")
await window.getByRole("button", { name: "smoke/secret", exact: true }).waitFor()
await window.getByRole("checkbox", { name: "Pick smoke/secret" }).click()
await window.getByRole("button", { name: "Delete 1 picked" }).click()
const deleteSecrets = window.getByRole("alertdialog")
await deleteSecrets.getByRole("switch", { name: "Delete now, without recovery" }).click()
await deleteSecrets.getByRole("button", { name: "Delete now" }).click()
await window
  .getByRole("button", { name: "smoke/secret", exact: true })
  .waitFor({ state: "detached" })
await shot("11-secrets")

console.log("SSM: paste parameters, browse to their path, edit, restore and label a version")
await mainNav.getByRole("button", { name: "SSM", exact: true }).click()
await window.getByRole("heading", { name: "Parameter Store" }).waitFor()
await closeAllToasts()
await window.getByRole("button", { name: "Paste parameters" }).click()
const pasteDialog = window.getByRole("dialog")
await pasteDialog
  .getByLabel("JSON object or .env lines")
  .fill('{"smoke": {"greeting": "hello parameter", "config": "{\\"debug\\": true}"}}')
await pasteDialog.getByRole("button", { name: "Write 2 parameters" }).click()
await pasteDialog.waitFor({ state: "detached" })
const ssmList = window.getByRole("table", { name: "Parameters" })
await ssmList.getByText("2 parameters", { exact: true }).waitFor()
await ssmList.getByRole("button", { name: "smoke/", exact: true }).click()
await window
  .getByRole("navigation", { name: "breadcrumb" })
  .getByText("smoke", { exact: true })
  .waitFor()
// A JSON value shows formatted.
await ssmList.getByRole("button", { name: "/smoke/config", exact: true }).click()
// The panel's Copy row keeps it raw; the value itself is indented.
await window
  .getByRole("complementary", { name: "/smoke/config" })
  .locator("pre", { hasText: /\{\s+"debug": true\s+\}/ })
  .waitFor()
await ssmList.getByRole("button", { name: "/smoke/greeting", exact: true }).click()
const parameterPanel = window.getByRole("complementary", { name: "/smoke/greeting" })
const parameterValue = parameterPanel.locator("pre")
await parameterValue.getByText("hello parameter").waitFor()
// Edit starts from the current value and writes version 2.
await closeAllToasts()
await parameterPanel.getByRole("button", { name: "Edit", exact: true }).click()
const editDialog = window.getByRole("dialog")
await editDialog.getByLabel("Value", { exact: true }).fill("hello again")
await editDialog.getByRole("button", { name: "Save", exact: true }).click()
await editDialog.waitFor({ state: "detached" })
await parameterValue.getByText("hello again").waitFor()
// Restore writes version 1's value as version 3, then a label goes on it.
await parameterPanel.getByRole("tab", { name: "History" }).click()
await parameterPanel.getByRole("button", { name: "Restore version 1" }).click()
await window.getByText("Restored version 1 of /smoke/greeting as version 3").waitFor()
await parameterValue.getByText("hello parameter").waitFor()
await parameterPanel.getByRole("button", { name: "Add a label to version 3" }).click()
const labelDialog = window.getByRole("dialog")
await labelDialog.getByLabel("Label", { exact: true }).fill("stable")
await labelDialog.getByRole("button", { name: "Label", exact: true }).click()
await labelDialog.waitFor({ state: "detached" })
await parameterPanel.getByText("stable", { exact: true }).waitFor()
await shot("12-ssm")

console.log("SSM: read the path as code does, then delete everything under it")
await closeAllToasts()
await window.getByRole("button", { name: "Read path" }).click()
const readDialog = window.getByRole("dialog")
await readDialog.getByRole("button", { name: "Read", exact: true }).click()
await readDialog.getByText("2 parameters under /smoke/, at every level").waitFor()
await shot("12-ssm-read-path")
await window.keyboard.press("Escape")
await readDialog.waitFor({ state: "detached" })
await window.getByRole("button", { name: "Delete everything under /smoke/" }).click()
const deletePathDialog = window.getByRole("dialog")
await deletePathDialog.getByLabel("Type the path to confirm").fill("/smoke/")
await deletePathDialog.getByRole("button", { name: "Delete", exact: true }).click()
await window.getByText("Nothing under /smoke/").waitFor()
await shot("12-ssm-reset")

console.log("KMS: create a key, encrypt and decrypt with it; decrypt again without naming the key")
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
// A symmetric key rotates; its section shows on the key's page.
await window.getByRole("button", { name: "Rotate now" }).waitFor()
await shot("13-kms")
const smokeCiphertext = await window
  .getByRole("tabpanel", { name: "Decrypt" })
  .getByLabel("Ciphertext (base64)")
  .inputValue()
await mainNav.getByRole("button", { name: "Encrypt and decrypt", exact: true }).click()
await window.getByRole("heading", { name: "Encrypt and decrypt" }).waitFor()
await window.getByLabel("Ciphertext (base64)").fill(smokeCiphertext)
await window.getByRole("button", { name: "Decrypt", exact: true }).click()
// KMS found the key from the ciphertext itself.
const decrypted = window.getByRole("region", { name: "Decrypted" })
await decrypted.getByText("Made with key").waitFor()
await decrypted.getByText("round trip", { exact: true }).waitFor()
await shot("13-kms-crypto")

console.log(
  "EventBridge: a rule sends my.app events to the queue; test its pattern; put one, see where it went",
)
await mainNav.getByRole("button", { name: "EventBridge", exact: true }).click()
await window.getByRole("heading", { name: "Event buses" }).waitFor()
await window.getByRole("button", { name: "default", exact: true }).click()
await window.getByRole("heading", { name: "default", exact: true }).waitFor()
await window.getByRole("button", { name: "Create rule" }).click()
await window.getByRole("dialog").getByLabel("Name", { exact: true }).fill("smoke-rule")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("table", { name: "Rules" }).getByText("smoke-rule").waitFor()
await window.getByRole("button", { name: "Show rule smoke-rule" }).click()
// The sample event (source my.app) matches the rule's pattern, as the instance decides.
await window.getByRole("button", { name: "Test pattern" }).click()
await window.getByText("Matches: the rule sends this event to its targets.").waitFor()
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
await window
  .getByRole("status", { name: "Where it went" })
  .getByText("matched: sent to smoke-queue")
  .waitFor()
await shot("14-eventbridge")
await window.keyboard.press("Escape")
await mainNav.getByRole("button", { name: "SQS", exact: true }).click()
await window.getByRole("button", { name: "smoke-queue", exact: true }).click()
await window.getByRole("button", { name: "Show messages" }).click()
await receivedList
  .getByText(/my\.app/)
  .first()
  .waitFor()

console.log(
  "CloudWatch Logs: a group named with slashes, an event followed live, queried, a pattern tested",
)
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
// Live follows every stream of the group.
await window
  .getByRole("log", { name: "Following /smoke/app" })
  .getByText("hello from the logs smoke test")
  .waitFor()
await shot("15-logs")
await window.getByRole("tab", { name: "Insights" }).click()
await window.getByRole("button", { name: "Run query" }).click()
await window
  .getByRole("table", { name: "Query results" })
  .getByText("hello from the logs smoke test")
  .waitFor()
await shot("15-logs-insights")
await window.getByRole("tab", { name: "Settings" }).click()
await window.getByRole("button", { name: "Test pattern" }).click()
await window.getByText(/^Matches line 1/).waitFor()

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

console.log("CloudWatch: put a datapoint, see the metric listed, its alarm, the alarm counts")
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
// Putting the datapoint charted its metric, which names the alarm watching it.
await window.getByText("Alarms on this metric:").waitFor()
await shot("19-cloudwatch-metrics")
await window.getByRole("button", { name: /smoke-alarm/ }).click()
await window.getByRole("heading", { name: "smoke-alarm", exact: true }).waitFor()
await mainNav.getByRole("button", { name: "Alarms", exact: true }).click()
await window.getByRole("button", { name: /^All \(1\)$/ }).waitFor()

console.log("X-Ray: send a test trace, open it, see its timeline")
await mainNav.getByRole("button", { name: "X-Ray", exact: true }).click()
await window.getByRole("heading", { name: "Traces", exact: true }).waitFor()
await window.getByRole("button", { name: "Send a test trace" }).click()
await window.getByLabel("Service name").fill("checkout")
await window.getByLabel("Subsegment name").fill("database")
await window.getByRole("dialog").getByRole("button", { name: "Send", exact: true }).click()
const firstToast = window.getByText(/^Sent trace 1-/)
await firstToast.waitFor()
const firstTrace = (await firstToast.textContent()).replace("Sent trace ", "").trim()
await window
  .getByRole("table", { name: "Traces" })
  .getByRole("button", { name: /^1-[0-9a-f]{8}-/ })
  .first()
  .click()
const timeline = window.getByRole("list", { name: "Timeline" })
await timeline.getByRole("button", { name: /^checkout,/ }).waitFor()
await timeline.getByRole("button", { name: /^database,/ }).waitFor()

console.log("X-Ray: send a fault across two services, open it by its ID, read its exception")
const xrayPages = mainNav.locator("#nav-xray-pages")
await xrayPages.getByRole("button", { name: "Traces", exact: true }).click()
await window.getByRole("heading", { name: "Traces", exact: true }).waitFor()
await window.getByRole("button", { name: "Send a test trace" }).click()
const traceSendDialog = window.getByRole("dialog")
await traceSendDialog.getByRole("button", { name: "Start from a preset" }).click()
await window.getByRole("menuitem", { name: "A fault with an exception" }).click()
await traceSendDialog.getByRole("button", { name: "Send", exact: true }).click()
const sentToast = window.getByText(/^Sent trace 1-/).filter({ hasNotText: firstTrace })
await sentToast.waitFor()
const faultTrace = (await sentToast.textContent()).replace("Sent trace ", "").trim()
await window.getByLabel("Filter expression").fill(faultTrace)
await window.getByRole("button", { name: "Filter", exact: true }).click()
await window.getByRole("heading", { name: faultTrace, exact: true }).waitFor()
await timeline.getByRole("button", { name: /^payments, .*, fault$/ }).click()
await window
  .getByRole("complementary", { name: "Segment details" })
  .getByText("Card declined")
  .waitFor()
await shot("17-xray")

console.log("X-Ray: create a group for faults, then view its traces")
await xrayPages.getByRole("button", { name: "Groups", exact: true }).click()
await window.getByRole("heading", { name: "Groups", exact: true }).waitFor()
await window.getByRole("button", { name: "Create group" }).click()
const groupDialog = window.getByRole("dialog")
await groupDialog.getByLabel("Name", { exact: true }).fill("smoke-faults")
await groupDialog.getByLabel("Filter expression").fill("fault")
await groupDialog.getByRole("button", { name: "Create", exact: true }).click()
await window
  .getByRole("table", { name: "Groups" })
  .getByRole("cell", { name: "smoke-faults", exact: true })
  .waitFor()
await shot("17-xray-groups")
await window.getByRole("button", { name: "View traces of group smoke-faults" }).click()
await window.getByRole("heading", { name: "Traces", exact: true }).waitFor()
await window.getByRole("combobox", { name: "Group" }).getByText("smoke-faults").waitFor()

console.log("X-Ray: create a sampling rule, see it listed by priority")
await xrayPages.getByRole("button", { name: "Sampling rules", exact: true }).click()
await window.getByRole("heading", { name: "Sampling rules", exact: true }).waitFor()
await window.getByRole("button", { name: "Create rule" }).click()
const samplingRuleDialog = window.getByRole("dialog")
await samplingRuleDialog.getByLabel("Rule name").fill("smoke-rule")
await samplingRuleDialog.getByLabel("Service name").fill("checkout")
await samplingRuleDialog.getByRole("button", { name: "Create", exact: true }).click()
await window
  .getByRole("table", { name: "Sampling rules" })
  .getByRole("cell", { name: "smoke-rule", exact: true })
  .waitFor()
await shot("17-xray-sampling")

console.log("Route 53: create a zone, add an A record, import another, filter, export, test")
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
await records.getByText("www.smoke.example.com.", { exact: true }).waitFor()
// The zone's and the record's toasts would cover Look up (they never leave on their own here).
await closeAllToasts()
await window.getByLabel("Name to look up").fill("www")
await window.getByRole("button", { name: "Look up" }).click()
await window.getByText("NOERROR").waitFor()
// BIND lines in, the filter narrows, the zone goes out as BIND, a row tests itself.
await window.getByRole("button", { name: "Import", exact: true }).click()
await window.getByRole("dialog").getByLabel("Records").fill("api 60 IN A 192.0.2.2")
await window.getByRole("dialog").getByText("UPSERT 1 records").waitFor()
await window.getByRole("dialog").getByRole("button", { name: "Apply" }).click()
await records.getByText("api.smoke.example.com.", { exact: true }).waitFor()
await window.getByLabel("Filter records").fill("api")
await records.getByText("www.smoke.example.com.", { exact: true }).waitFor({ state: "detached" })
await window.getByRole("button", { name: "Test A record api.smoke.example.com." }).click()
await window.getByText("api.smoke.example.com. A: NOERROR").waitFor()
await window.getByLabel("Filter records").fill("")
await window.getByRole("button", { name: "Export BIND" }).click()
await window.getByText(/^Copied \d+ records as BIND lines$/).waitFor()
const bind = await app.evaluate(({ clipboard }) => clipboard.readText())
assert.match(bind, /^\$ORIGIN smoke\.example\.com\.$/m)
assert.match(bind, /^api\.smoke\.example\.com\. 60 IN A 192\.0\.2\.2$/m)
await shot("16-route53")

console.log(
  "IAM: a policy, a user with a key ready to paste and the policy, its effective permissions; a role",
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
await window
  .getByRole("dialog")
  .getByRole("button", { name: "Copy the environment variables" })
  .waitFor()
await window.getByRole("button", { name: "Done" }).click()
await window.getByRole("button", { name: /^Delete access key / }).waitFor()
await window.getByRole("button", { name: "Attach policy" }).click()
await window.getByRole("button", { name: "Attach smoke-policy" }).click()
await window
  .getByRole("table", { name: "Attached policies" })
  .getByRole("button", { name: "smoke-policy", exact: true })
  .waitFor()
await window.keyboard.press("Escape")
// The starter policy's statement, with the policy it comes from.
const effective = window.getByRole("table", { name: "Effective permissions" })
await effective.getByRole("cell", { name: "s3:GetObject" }).waitFor()
await effective.getByRole("link", { name: "smoke-policy" }).waitFor()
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

console.log("STS: from smoke-role's page, see the caller's account, assume the role")
await window.getByRole("button", { name: "Assume role" }).click()
await window.getByRole("heading", { name: "Caller identity" }).waitFor()
await window.getByText("000000000000").first().waitFor()
// IAM's role page picked the role; the picker says the account may assume it.
await window.getByRole("combobox", { name: "Role" }).getByText("smoke-role").waitFor()
await window.getByText(/^Trusts this account; sessions last at most 1 h\.$/).waitFor()
await window.getByRole("button", { name: "Assume role" }).click()
await window
  .getByText("arn:aws:sts::000000000000:assumed-role/smoke-role/emulator-ui")
  .first()
  .waitFor()
await window
  .getByRole("table", { name: "Sessions started" })
  .getByRole("cell", { name: "smoke-role", exact: true })
  .waitFor()
await shot("22-sts")
// Copying the credentials writes the clipboard; the page still can't read it.
await window.getByRole("button", { name: "Reveal secret access key and session token" }).click()
await window.getByRole("button", { name: "Copy as environment variables" }).click()
await window.getByText("Copied as environment variables").waitFor()
const copied = await app.evaluate(({ clipboard }) => clipboard.readText())
assert.match(copied, /^export AWS_ACCESS_KEY_ID=/m)
assert.match(copied, /^export AWS_SESSION_TOKEN=/m)
// The pasted shell calls this instance, trusting its CA, not AWS.
assert.match(copied, /^export AWS_ENDPOINT_URL=https:\/\/127\.0\.0\.1:\d+$/m)
assert.match(copied, /^export AWS_CA_BUNDLE=.*\/ca\.pem$/m)
const pageRead = await window.evaluate(() =>
  navigator.clipboard.readText().then(
    () => "read",
    () => "refused",
  ),
)
assert.equal(pageRead, "refused")
await window.getByRole("button", { name: "Hide" }).click()

console.log(
  "Cognito: a pool, an app client, a user ready at once; search; Sign in as; the token's claims",
)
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
// A permanent password makes the user CONFIRMED at once.
await window.getByRole("dialog").getByLabel("Password", { exact: true }).fill("Smoke-pass1")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("dialog").waitFor({ state: "detached" })
await window.getByRole("combobox", { name: "Search by" }).click()
await window.getByRole("option", { name: "Username" }).click()
await window.getByLabel("Search users").fill("smoke")
await window.getByText("CONFIRMED", { exact: true }).first().waitFor()
await window.getByRole("button", { name: "Sign in as smoke-user" }).click()
const signIn = window.getByRole("tabpanel", { name: "Sign in" })
assert.equal(await signIn.getByLabel("Username").inputValue(), "smoke-user")
await signIn.getByLabel("Password").fill("Smoke-pass1")
await signIn.getByRole("button", { name: "Sign in" }).click()
await window.getByRole("heading", { name: "Signed in" }).waitFor()
const claims = window.getByRole("table", { name: "ID token claims" })
await claims.getByRole("cell", { name: "smoke-user", exact: true }).waitFor()
await shot("20-cognito")

console.log("Cognito's generic console lists pools, then a pool's clients, given their input")
await mainNav
  .locator("#nav-cognitoidentityprovider-pages")
  .getByRole("button", { name: "Operations", exact: true })
  .click()
await window.getByRole("button", { name: "Open the generic console" }).click()
await window.getByRole("heading", { name: "Cognito console" }).waitFor()
const things = window.getByRole("navigation", { name: "Things" })
await things.getByRole("button", { name: "UserPool", exact: true }).click()
// ListUserPools requires MaxResults; ListUserPoolClients requires UserPoolId.
const poolsInput = window.getByRole("form", { name: "ListUserPools input" })
await poolsInput.getByLabel("MaxResults", { exact: true }).fill("60")
await poolsInput.getByRole("button", { name: "List", exact: true }).click()
const poolRow = window
  .getByRole("table", { name: "UserPool items" })
  .getByRole("row", { name: /smoke-pool/ })
const poolId = await poolRow.getByRole("cell").first().textContent()
await things.getByRole("button", { name: "UserPoolClient", exact: true }).click()
const listInput = window.getByRole("form", { name: "ListUserPoolClients input" })
const listButton = listInput.getByRole("button", { name: "List", exact: true })
assert.equal(await listButton.isDisabled(), true)
await listInput.getByLabel("UserPoolId", { exact: true }).fill(poolId)
await listButton.click()
await window
  .getByRole("table", { name: "UserPoolClient items" })
  .getByText("smoke-client", { exact: true })
  .waitFor()
await shot("20-cognito-generic-console")

console.log("Inbox: a sign-up's code, captured on the managed instance, confirms the user")
// A pool that verifies email sends a code on sign-up; capture points it at its forwarder.
const inboxPool = (
  await callService("cognitoidentityprovider", "CreateUserPool", {
    PoolName: "smoke-inbox",
    AutoVerifiedAttributes: ["email"],
  })
).UserPool.Id
const inboxClient = (
  await callService("cognitoidentityprovider", "CreateUserPoolClient", {
    UserPoolId: inboxPool,
    ClientName: "smoke-inbox-client",
  })
).UserPoolClient.ClientId
async function inboxList() {
  const envelope = await window.evaluate(
    (instance) => window.awsEmulatorUi.invoke("inbox.list", { instance }),
    port,
  )
  assert.ok(envelope.ok, `inbox.list failed: ${JSON.stringify(envelope.error)}`)
  return envelope.result
}
const captureDeadline = Date.now() + timeout
for (;;) {
  const { capture } = await inboxList()
  if (capture.pools.some((pool) => pool.userPoolId === inboxPool && pool.captured)) break
  assert.ok(
    Date.now() < captureDeadline,
    `capture never covered the pool: ${JSON.stringify(capture)}`,
  )
  await new Promise((resolve) => setTimeout(resolve, 500))
}
await callService("cognitoidentityprovider", "SignUp", {
  ClientId: inboxClient,
  Username: "smoke-inbox-user",
  Password: "Smoke-pass1",
  UserAttributes: [{ Name: "email", Value: "smoke@example.com" }],
})
await window.getByRole("banner").getByRole("button", { name: "Inbox", exact: true }).click()
await window.getByRole("heading", { name: "Inbox", exact: true }).waitFor()
const inboxRow = window
  .getByRole("table", { name: "Messages" })
  .getByRole("row", { name: /smoke-inbox-user/ })
await inboxRow.getByText("smoke@example.com").waitFor()
await inboxRow.getByText("Sign-up", { exact: true }).waitFor()
const inboxCode = await inboxRow.locator("code").textContent()
assert.match(inboxCode, /^\d{6}$/)
await callService("cognitoidentityprovider", "ConfirmSignUp", {
  ClientId: inboxClient,
  Username: "smoke-inbox-user",
  ConfirmationCode: inboxCode,
})
const inboxUser = await callService("cognitoidentityprovider", "AdminGetUser", {
  UserPoolId: inboxPool,
  Username: "smoke-inbox-user",
})
assert.equal(inboxUser.UserStatus, "CONFIRMED")
await shot("20-inbox")

console.log(
  "SES: a template rendered, a paused configuration set, an address verified, two sends counted",
)
await mainNav.getByRole("button", { name: "SES", exact: true }).click()
await window.getByRole("heading", { name: "Email identities" }).waitFor()
await mainNav.getByRole("button", { name: "Templates", exact: true }).click()
await window.getByRole("button", { name: "Create template" }).click()
await window.getByRole("dialog").getByLabel("Name").fill("smoke-welcome")
await window.getByRole("dialog").getByLabel("Subject").fill("Hi {{name}}")
await window.getByRole("dialog").getByLabel("Text").fill("Hello {{name}}")
await window.getByRole("dialog").getByRole("button", { name: "Save" }).click()
await window.getByRole("button", { name: "smoke-welcome", exact: true }).click()
await window.getByRole("button", { name: "Render" }).click()
await window
  .getByRole("region", { name: "Rendered message" })
  .getByText(/Hi sample name/)
  .waitFor()
await shot("23-ses-template")
await mainNav.getByRole("button", { name: "Configuration sets", exact: true }).click()
await window.getByRole("button", { name: "Create configuration set" }).click()
await window.getByRole("dialog").getByLabel("Name").fill("smoke-set")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("switch", { name: "Sending through smoke-set" }).click()
await window.getByText("smoke-set is paused").waitFor()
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
// Again, from the template, with its data.
await sendDialog.getByRole("tab", { name: "Template" }).click()
await sendDialog.getByRole("combobox", { name: "Template" }).click()
await window.getByRole("option", { name: "smoke-welcome" }).click()
await sendDialog.getByLabel("Template data").fill('{"name": "Ana"}')
await sendDialog.getByRole("button", { name: "Send again" }).click()
await window.getByText("Sent a test email").first().waitFor()
await window.keyboard.press("Escape")
await mainNav.getByRole("button", { name: "Sending", exact: true }).click()
await window.getByText("2 of 200").waitFor()

console.log(
  "ECR: create a repository, push a test image, tag it, read its manifest, settings, lifecycle",
)
await mainNav.getByRole("button", { name: "ECR", exact: true }).click()
await window.getByRole("heading", { name: "ECR repositories" }).waitFor()
await window.getByRole("button", { name: "Create repository" }).click()
await window.getByLabel("Repository name").fill("smoke-repo")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-repo", exact: true }).waitFor()
await window.getByRole("button", { name: "Push test image" }).click()
await window.getByText("Pushed a test image as smoke-repo:test").waitFor()
const ecrImages = window.getByRole("table", { name: "Images" })
await ecrImages.getByText("test", { exact: true }).waitFor()
// A second tag without Docker, then the image's references and manifest.
await ecrImages.getByRole("button", { name: /^Add a tag to image / }).click()
await window.getByRole("dialog").getByLabel("Tag").fill("v1")
await window.getByRole("dialog").getByRole("button", { name: "Add tag" }).click()
await ecrImages.getByText("v1", { exact: true }).waitFor()
await ecrImages.getByRole("button", { name: /^Show image / }).click()
await ecrImages.getByText("Pull by tag").waitFor()
await ecrImages.getByRole("list", { name: "Layers" }).waitFor()
await shot("24-ecr")
await ecrImages.getByRole("button", { name: "Remove tag v1" }).click()
await ecrImages.getByText("v1", { exact: true }).waitFor({ state: "detached" })
await window.getByRole("tab", { name: "Settings" }).click()
await window.getByRole("switch", { name: "Scan on push" }).click()
await window.getByText("Scan on push is on").waitFor()
await window.getByRole("tab", { name: "Lifecycle policy" }).click()
await window.getByRole("list", { name: "Rules in words" }).waitFor()
await window.getByRole("button", { name: "Save lifecycle policy" }).click()
await window.getByRole("button", { name: "Delete lifecycle policy" }).waitFor()
await shot("24-ecr-lifecycle")

console.log(
  "CloudTrail: open smoke-queue's CreateQueue event and its record; follow; create, start and tag a trail",
)
await mainNav.getByRole("button", { name: "CloudTrail", exact: true }).click()
await window.getByRole("heading", { name: "Event history" }).waitFor()
await window.getByRole("combobox", { name: "Lookup attribute" }).click()
await window.getByRole("option", { name: "Event name" }).click()
await window.getByLabel("Attribute value").fill("CreateQueue")
await window.getByRole("button", { name: "Look up", exact: true }).click()
const events = window.getByRole("table", { name: "Events" })
// The rows don't name the queue, and the inbox's capture created a queue of its
// own (more than once, if its setup was retried), so open each CreateQueue,
// oldest first, until the record is smoke-queue's.
const createQueues = events.getByRole("button", { name: /^Open event CreateQueue/ })
await createQueues.first().waitFor()
const eventPanel = window.getByRole("complementary", { name: "CreateQueue" })
const oldest = (await createQueues.count()) - 1
let smokeQueueEvent = false
for (let i = oldest; i >= 0 && !smokeQueueEvent; i--) {
  await createQueues.nth(i).click()
  // The panel opens on its details; once on the record, it stays there for the next event.
  if (i === oldest) {
    await eventPanel.getByText("Event source", { exact: true }).waitFor()
  }
  await eventPanel.getByRole("tab", { name: "Record" }).click()
  smokeQueueEvent = await eventPanel
    .getByText(/smoke-queue/)
    .first()
    .waitFor({ timeout: 5_000 })
    .then(
      () => true,
      () => false,
    )
}
assert.ok(smokeQueueEvent, "no CreateQueue event's record names smoke-queue")
await shot("25-cloudtrail-events")
// Following reads only the events since the press, until stopped.
await window.getByRole("button", { name: "Follow from now" }).click()
await window.getByText(/^Following since/).waitFor()
await window.getByRole("button", { name: "Stop following" }).click()
await window.getByRole("button", { name: "Follow from now" }).waitFor()
await mainNav.getByRole("button", { name: "Trails", exact: true }).click()
await window.getByRole("button", { name: "Create trail" }).click()
const trailDialog = window.getByRole("dialog")
await trailDialog.getByLabel("Name", { exact: true }).fill("smoke-trail")
await trailDialog.getByRole("combobox", { name: "S3 bucket" }).click()
await window.getByRole("option", { name: "smoke-bucket" }).click()
await trailDialog.getByRole("button", { name: "Create", exact: true }).click()
// Creating a trail opens its page.
await window.getByRole("heading", { name: "smoke-trail", exact: true }).waitFor()
await window.getByRole("button", { name: "Start logging for trail smoke-trail" }).click()
await window.getByRole("button", { name: "Stop logging for trail smoke-trail" }).waitFor()
await window.getByLabel("Tag key").fill("env")
await window.getByLabel("Tag value").fill("smoke")
await window.getByRole("button", { name: "Add tag" }).click()
await window.getByRole("cell", { name: "env", exact: true }).waitFor()
await window.getByRole("heading", { name: "Events recorded" }).waitFor()
await shot("25-cloudtrail-trail")

console.log("Active services: SQS and CloudTrail are active; SQS opens its custom console")
await activeEntry.click()
const activeIntegration = window.getByRole("table", {
  name: "Application Integration active services",
})
await activeIntegration.getByRole("link", { name: "SQS", exact: true }).waitFor()
await window
  .getByRole("table", { name: "Management & Governance active services" })
  .getByRole("link", { name: "CloudTrail", exact: true })
  .waitFor()
await shot("25-active-services")
await activeIntegration.getByRole("link", { name: "SQS", exact: true }).click()
await window.getByRole("table", { name: "Queues" }).waitFor()

console.log(
  "Lambda: smoke-fn from inline Python; a test, then an SQS event with its report; its logs",
)
await mainNav.getByRole("button", { name: "Lambda", exact: true }).click()
await window.getByRole("heading", { name: "Lambda functions" }).waitFor()
await window.getByRole("button", { name: "Create function" }).click()
const fnDialog = window.getByRole("dialog")
await fnDialog.getByLabel("Function name").fill("smoke-fn")
await fnDialog.getByRole("button", { name: "Create basic execution role" }).click()
await fnDialog.getByText("emulator-ui-lambda-role").first().waitFor()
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
// An SQS message as SQS sends it; the REPORT line read into numbers.
await window.getByRole("button", { name: "SQS message" }).click()
await window.getByRole("button", { name: "Run test" }).click()
await window
  .getByText(/"eventSource": "aws:sqs"/)
  .first()
  .waitFor()
await window
  .getByRole("definition")
  .filter({ hasText: /^\d+(\.\d+)? ms$/ })
  .first()
  .waitFor()
await shot("28-lambda")
await window.getByRole("tab", { name: "Logs" }).click()
// In the Logs tab's log: the Test tab's log output starts with the same line,
// and stays visible for a moment after the click. Each line here starts with
// its time and stream, so the match isn't anchored.
await window
  .getByRole("log", { name: "Following /aws/lambda/smoke-fn" })
  .getByText(/START RequestId:/)
  .first()
  .waitFor()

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
// The function's policy lets this API invoke it (the integration added the statement).
await window
  .getByRole("table", { name: "Integrations" })
  .getByText("Allowed", { exact: true })
  .waitFor()
await window.getByRole("button", { name: "Add route" }).click()
await window.getByRole("dialog").getByLabel("Path").fill("/hello")
await window.getByRole("dialog").getByRole("button", { name: "Save route" }).click()
await window.getByRole("table", { name: "Routes" }).getByText("GET /hello").waitFor()
// The endpoint is whatever the release reports: 1.0.1046 put each API under
// /_aws/execute-api/<id>, 1.0.1296 at the root.
await window
  .getByText(/curl -k https:\/\/127\.0\.0\.1:\d+(\/_aws\/execute-api\/[a-z0-9]+)?\/hello/)
  .waitFor()
await shot("27-apigateway")

console.log(
  "ACM: request an exportable certificate in smoke.example.com, add its records, export it",
)
await mainNav.getByRole("button", { name: "ACM", exact: true }).click()
await window.getByRole("heading", { name: "Certificates", exact: true }).waitFor()
await window.getByRole("button", { name: "Request certificate" }).click()
await window.getByLabel("Domain name").fill("www.smoke.example.com")
await window.getByRole("dialog").getByRole("switch", { name: "Allow export" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Request", exact: true }).click()
await window.getByRole("heading", { name: "www.smoke.example.com", exact: true }).waitFor()
await window.getByRole("button", { name: "Add the records to Route 53" }).click()
await window.getByText("Issued", { exact: true }).first().waitFor()
await shot("26-acm")
// Export: the certificate and its key, encrypted with the passphrase.
await window.getByRole("button", { name: "Export", exact: true }).click()
await window.getByRole("dialog").getByLabel("Passphrase").fill("smoke-pass")
await window.getByRole("dialog").getByRole("button", { name: "Export", exact: true }).click()
await window
  .getByRole("dialog")
  .getByText(/BEGIN ENCRYPTED PRIVATE KEY/)
  .waitFor()
await shot("26-acm-export")
await window.keyboard.press("Escape")

console.log("WAF: an IP set with this machine added, a web ACL rule blocking it, switched to Count")
await mainNav.getByRole("button", { name: "WAF", exact: true }).click()
await window.getByRole("heading", { name: "Web ACLs", exact: true }).waitFor()
await mainNav.getByRole("button", { name: "IP sets", exact: true }).click()
await window.getByRole("heading", { name: "IP sets", exact: true }).waitFor()
await window.getByRole("button", { name: "Create IP set" }).click()
await window.getByRole("dialog").getByLabel("Name", { exact: true }).fill("smoke-ips")
await window.getByRole("dialog").getByLabel("Addresses").fill("192.0.2.0/24")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("button", { name: "Edit addresses of IP set smoke-ips" }).waitFor()
await window.getByRole("button", { name: "Add this machine (127.0.0.1/32)" }).click()
await window.getByText("Added 127.0.0.1/32 to smoke-ips").waitFor()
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
// Count instead of Block, and the whole web ACL as JSON.
await window.getByRole("combobox", { name: "Action of rule block-smoke-ips" }).click()
await window.getByRole("option", { name: "Count", exact: true }).click()
await window.getByText("Rule block-smoke-ips: Count").waitFor()
await window.getByRole("button", { name: "JSON", exact: true }).click()
await window
  .getByRole("region", { name: "Web ACL JSON" })
  .getByText(/"Count": \{\}/)
  .waitFor()
await shot("31-waf")
await window
  .getByRole("region", { name: "Web ACL JSON" })
  .getByRole("button", { name: "Close" })
  .click()

console.log(
  "CloudFront: a distribution in front of smoke-bucket, a path tried, invalidations, its JSON",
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
await window.getByRole("button", { name: "Invalidate everything" }).click()
await window.getByText("Invalidating every path (/*)").waitFor()
await window.getByLabel("Path", { exact: true }).fill("/photos/cat.jpg")
await window.getByText(/^Served by the default behavior, from origin /).waitFor()
await window
  .getByText(/curl -i --cacert .*\/ca\.pem .*\/photos\/cat\.jpg/)
  .first()
  .waitFor()
// A toast can sit over the button; the steps before leave a few.
await closeAllToasts()
await window.getByRole("button", { name: "Show JSON" }).click()
await window.getByText(/"DefaultCacheBehavior"/).waitFor()
await shot("30-cloudfront")

console.log(
  "KeyValueStore: create a store with a first key, add a key, filter, export; a function reads it",
)
await mainNav.getByRole("button", { name: "KeyValueStore", exact: true }).click()
await window.getByRole("heading", { name: "Key value stores", exact: true }).waitFor()
await window.getByRole("button", { name: "Create key value store" }).click()
await window.getByRole("dialog").getByLabel("Name", { exact: true }).fill("smoke-kvs")
await window.getByRole("dialog").getByLabel("First keys (optional)").fill("color=blue")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByText("READY", { exact: true }).first().waitFor()
await window.getByRole("button", { name: "smoke-kvs", exact: true }).click()
await window.getByRole("heading", { name: "smoke-kvs", exact: true }).waitFor()
await window.getByRole("button", { name: "Add key" }).click()
await window.getByRole("dialog").getByLabel("Key", { exact: true }).fill("greeting")
await window.getByRole("dialog").getByLabel("Value", { exact: true }).fill("hello")
await window.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click()
await window.getByRole("button", { name: 'Edit key "greeting"' }).waitFor()
// The first key arrived once the store was READY; the filter narrows to one.
await window.getByRole("button", { name: 'Edit key "color"' }).waitFor()
await window.getByLabel("Filter keys").fill("greet")
await window.getByRole("button", { name: 'Edit key "color"' }).waitFor({ state: "detached" })
await window.getByText("1 of 2 keys.").waitFor()
await window.getByRole("button", { name: "Export" }).click()
await window.getByText("Copied 2 keys in AWS's import format").waitFor()
const exported = JSON.parse(await app.evaluate(({ clipboard }) => clipboard.readText()))
assert.deepEqual(exported, {
  data: [
    { key: "color", value: "blue" },
    { key: "greeting", value: "hello" },
  ],
})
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
await window.getByText(/^No distribution runs it/).waitFor()
await window.getByRole("button", { name: "Run test" }).click()
await window.getByText("Succeeded", { exact: true }).waitFor()
await window
  .getByText(/"value": "hello"/)
  .first()
  .waitFor()
await shot("29-cloudfront-function")
// The store's page lists the function that reads it.
await mainNav.getByRole("button", { name: "KeyValueStore", exact: true }).click()
await window.getByRole("button", { name: "smoke-kvs", exact: true }).click()
await window
  .getByRole("region", { name: "Associated functions" })
  .getByRole("button", { name: "smoke-cf-fn", exact: true })
  .waitFor()
await shot("29-kvs-store")

console.log(
  "RDS: a PostgreSQL database with a managed password; connect with it filled in; its logs",
)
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
// The password, read from its secret, fills in the URI and the environment.
await window.getByRole("button", { name: "Fill in the password" }).click()
await window.getByRole("button", { name: "Hide the password" }).waitFor()
await window.getByText(/^export PGPASSWORD='/m).waitFor()
assert.doesNotMatch(
  await window.getByRole("region", { name: "Connection URI" }).textContent(),
  /<password>/,
)
await shot("32-rds")
await window.getByRole("button", { name: "Hide the password" }).click()
await window.getByRole("tab", { name: "Logs" }).click()
await window.getByRole("list", { name: "Log files" }).getByRole("button").first().waitFor()
await window
  .getByText(/created with engine postgres/)
  .first()
  .waitFor()

console.log(
  "DynamoDB: a table; items as plain and DynamoDB JSON; a query filtered on a reserved word; PartiQL",
)
await mainNav.getByRole("button", { name: "DynamoDB", exact: true }).click()
await window.getByRole("heading", { name: "DynamoDB tables" }).waitFor()
await window.getByRole("button", { name: "Create table" }).click()
const tableDialog = window.getByRole("dialog")
await tableDialog.getByLabel("Table name").fill("smoke-table")
await tableDialog.getByLabel("Sort key", { exact: true }).fill("sk")
await tableDialog.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-table", exact: true }).waitFor()
await window.getByText("ACTIVE", { exact: true }).first().waitFor()
const itemDialog = window.getByRole("dialog")
await window.getByRole("button", { name: "Create item" }).click()
await itemDialog
  .getByLabel("Attributes")
  .fill('{"pk": "CUST#1", "sk": "ORDER#1", "status": "open", "total": 42}')
await itemDialog.getByRole("button", { name: "Save", exact: true }).click()
await window.getByRole("region", { name: "Notifications" }).getByText("Created the item").waitFor()
await closeAllToasts()
// A string set has no plain JSON form, so this one is written as DynamoDB JSON.
await window.getByRole("button", { name: "Create item" }).click()
await itemDialog.getByRole("switch", { name: "DynamoDB JSON" }).click()
await itemDialog
  .getByLabel("Attributes")
  .fill(
    '{"pk": {"S": "CUST#1"}, "sk": {"S": "ORDER#2"}, "status": {"S": "shipped"}, "tags": {"SS": ["a", "b"]}}',
  )
await itemDialog.getByRole("button", { name: "Save", exact: true }).click()
await window.getByRole("region", { name: "Notifications" }).getByText("Created the item").waitFor()
await itemDialog.waitFor({ state: "hidden" })
// "status" is a reserved word: the explorer names it through a placeholder.
await window.getByRole("combobox", { name: "Scan or query" }).click()
await window.getByRole("option", { name: "Query", exact: true }).click()
await window.getByLabel("pk (S)").fill("CUST#1")
await window.getByRole("button", { name: "Add filter" }).click()
await window.getByLabel("Filter 1 attribute").fill("status")
await window.getByLabel("Filter 1 value").fill("shipped")
await window.getByRole("button", { name: "Run", exact: true }).click()
await window.getByText("1 item returned of 2 read; filters dropped the rest.").waitFor()
const dynamoItems = window.getByRole("table", { name: "Items" })
await dynamoItems.getByText("{a, b}").waitFor()
await shot("34-dynamodb")
// The item with a set opens as DynamoDB JSON, which holds it exactly.
await dynamoItems.getByRole("button", { name: "Open item CUST#1" }).click()
await itemDialog.getByText('"SS"', { exact: false }).waitFor()
assert.equal(
  await itemDialog.getByRole("switch", { name: "DynamoDB JSON" }).getAttribute("aria-checked"),
  "true",
)
await window.keyboard.press("Escape")
await itemDialog.waitFor({ state: "hidden" })
await window.getByRole("tab", { name: "Settings" }).click()
await window.getByRole("button", { name: "Turn on" }).click()
await window.getByText(/^On \(ENABL/).waitFor()
await window.getByRole("button", { name: "Delete all items" }).click()
await window.getByRole("alertdialog").getByRole("button", { name: "Delete items" }).click()
await window.getByRole("region", { name: "Notifications" }).getByText("2 items deleted").waitFor()
await mainNav.getByRole("button", { name: "PartiQL editor", exact: true }).click()
await window.getByRole("heading", { name: "PartiQL editor" }).waitFor()
const statement = window.getByLabel("Statement")
await statement.fill(`INSERT INTO "smoke-table" VALUE {'pk': 'P', 'sk': '1', 'v': 5}`)
await window.getByRole("button", { name: "Run", exact: true }).click()
await window.getByText("Done.", { exact: true }).waitFor()
await statement.fill(`SELECT * FROM "smoke-table" WHERE pk = 'P'`)
await window.getByRole("button", { name: "Run", exact: true }).click()
await window.getByText("1 item returned.").waitFor()
await window
  .getByRole("table", { name: "Statement items" })
  .getByText("5", { exact: true })
  .waitFor()
await shot("34-dynamodb-partiql")

console.log(
  "Step Functions: a state machine with a role made for it; an execution waits on a callback, answered here",
)
await mainNav.getByRole("button", { name: "Step Functions", exact: true }).click()
await window.getByRole("heading", { name: "State machines", exact: true }).waitFor()
await window.getByRole("button", { name: "Create state machine" }).click()
const machineDialog = window.getByRole("dialog")
await machineDialog.getByLabel("Name").fill("smoke-machine")
await machineDialog.getByRole("button", { name: "Create a role for Step Functions" }).click()
await machineDialog
  .getByRole("combobox", { name: "Execution role" })
  .getByText("emulator-ui-step-functions")
  .waitFor()
const smokeQueueUrl = `https://127.0.0.1:${port}/000000000000/smoke-queue`
await machineDialog.getByRole("textbox", { name: "Definition" }).fill(
  JSON.stringify({
    StartAt: "Prepare",
    States: {
      Prepare: { Type: "Pass", Parameters: { "order.$": "$.order" }, Next: "Approve" },
      Approve: {
        Type: "Task",
        Resource: "arn:aws:states:::sqs:sendMessage.waitForTaskToken",
        Parameters: {
          QueueUrl: smokeQueueUrl,
          MessageBody: { "TaskToken.$": "$$.Task.Token", "order.$": "$.order" },
        },
        Next: "Done",
      },
      Done: { Type: "Succeed" },
    },
  }),
)
await machineDialog.getByText(/the definition checks out/).waitFor()
await machineDialog.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-machine", exact: true }).waitFor()
await window.getByRole("button", { name: "Start execution" }).click()
const startDialog = window.getByRole("dialog")
await startDialog.getByLabel("Name").fill("smoke-run")
await startDialog.getByLabel("Input").fill('{"order": "o-1"}')
await startDialog.getByRole("button", { name: "Start", exact: true }).click()
await window.getByRole("heading", { name: "smoke-run", exact: true }).waitFor()
// The task token was found in the parameters the task sent to the queue.
const callback = window.getByRole("region", { name: "Approve waits for a callback" })
assert.ok((await callback.getByLabel("Task token").inputValue()).length > 20)
await callback.getByLabel("Output").fill('{"approved": true}')
await callback.getByRole("button", { name: "Send success" }).click()
await callback.waitFor({ state: "detached" })
await window.getByRole("main").getByText("SUCCEEDED", { exact: true }).waitFor()
const steps = window.getByRole("table", { name: "Steps" })
await steps.getByRole("row", { name: /Approve.*Succeeded/ }).waitFor()
await shot("35-sfn")
await window.getByRole("tab", { name: "Input and output" }).click()
await window
  .getByRole("region", { name: "Output" })
  .getByText(/"approved": true/)
  .waitFor()
await window.getByRole("main").getByRole("button", { name: "smoke-machine", exact: true }).click()
await window.getByRole("tab", { name: "Definition" }).click()
await window.getByRole("list", { name: "States" }).getByText("Approve", { exact: true }).waitFor()
await window.getByRole("tab", { name: "Executions" }).click()
await window.getByRole("table", { name: "Executions" }).getByText("smoke-run").waitFor()
await shot("35-sfn-executions")

console.log(
  "Kinesis: a stream of 2 shards; records put and followed live from both; a reshard read through",
)
await mainNav.getByRole("button", { name: "Kinesis", exact: true }).click()
await window.getByRole("heading", { name: "Data streams", exact: true }).waitFor()
await window.getByRole("button", { name: "Create stream" }).click()
const streamDialog = window.getByRole("dialog")
await streamDialog.getByLabel("Stream name").fill("smoke-stream")
await streamDialog.getByRole("switch", { name: "On demand" }).click()
await streamDialog.getByLabel("Shards").fill("2")
await streamDialog.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-stream", exact: true }).waitFor()
await window.getByText(/^No records/).waitFor()
await window.getByRole("button", { name: "Follow", exact: true }).click()
await window.getByRole("button", { name: "Put records" }).click()
const recordsDialog = window.getByRole("dialog")
await recordsDialog.getByLabel("Data").fill('{"event": "click"}')
await recordsDialog.getByLabel("Times").fill("3")
await recordsDialog.getByRole("switch", { name: "One key per record" }).click()
await recordsDialog.getByRole("button", { name: "Put", exact: true }).click()
await window
  .getByRole("region", { name: "Notifications" })
  .getByText(/^Put 3 records in (1 shard|\d shards)$/)
  .waitFor()
// Following reads every shard again every 2 s, so the records arrive on their own.
await window.getByText("3 records from 2 shards, following.").waitFor()
const streamRecords = window.getByRole("table", { name: "Records" })
await streamRecords
  .getByRole("button", { name: /^Open record / })
  .first()
  .click()
await window
  .getByRole("region", { name: /^Record / })
  .getByText("JSON", { exact: true })
  .waitFor()
await shot("36-kinesis")
await window.getByRole("button", { name: "Pause", exact: true }).click()
await window.getByRole("tab", { name: "Shards" }).click()
await window.getByLabel("Open shards").fill("4")
await window.getByRole("button", { name: "Update shard count" }).click()
await window
  .getByRole("table", { name: "Shards" })
  .getByText("Closed", { exact: true })
  .first()
  .waitFor()
await shot("36-kinesis-shards")
// Read again from the oldest: the closed parents still hold the records, then their children go on.
await window.getByRole("tab", { name: "Data viewer" }).click()
await window.getByRole("button", { name: "Read", exact: true }).click()
// How many shards it still reads depends on whether the parents were read to their ends yet.
await window.getByText(/^3 records from [4-6] shards\.$/).waitFor()

console.log("ECS: a cluster, a task definition from the starter, a task run; why it stopped")
await mainNav.getByRole("button", { name: "ECS", exact: true }).click()
await window.getByRole("heading", { name: "ECS clusters" }).waitFor()
await window.getByRole("button", { name: "Create cluster" }).click()
await window.getByRole("dialog").getByLabel("Cluster name").fill("smoke-cluster")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-cluster", exact: true }).waitFor()
await mainNav.getByRole("button", { name: "Task definitions", exact: true }).click()
await window.getByRole("button", { name: "Register task definition" }).click()
const registerDialog = window.getByRole("dialog")
const starter = await registerDialog.getByLabel("Task definition JSON").inputValue()
await registerDialog
  .getByLabel("Task definition JSON")
  .fill(starter.replace('"family": "hello"', '"family": "smoke-hello"'))
await registerDialog.getByRole("button", { name: "Register", exact: true }).click()
await window
  .getByRole("region", { name: "Revision smoke-hello:1" })
  .getByRole("cell", { name: "node:24-alpine" })
  .waitFor()
await shot("37-ecs-task-definition")
await mainNav.getByRole("button", { name: "Clusters", exact: true }).click()
await window.getByRole("button", { name: "smoke-cluster", exact: true }).click()
await window.getByRole("button", { name: "Run task" }).click()
const runDialog = window.getByRole("dialog")
await runDialog.getByRole("combobox", { name: "Task definition" }).click()
await window.getByRole("option", { name: "smoke-hello", exact: true }).click()
await runDialog.getByText("Revision 1, the latest.").waitFor()
await runDialog.getByRole("button", { name: "Run", exact: true }).click()
await window.getByRole("table", { name: "Containers" }).waitFor()
// Whether its image runs here (Docker) or can't be pulled, it stops, and the page says why.
await window
  .getByRole("alert")
  .getByText(/^(EssentialContainerExited|TaskFailedToStart)$/)
  .waitFor({ timeout: 120_000 })
await shot("37-ecs")
await window.getByRole("main").getByRole("button", { name: "smoke-cluster", exact: true }).click()
await window.getByRole("tab", { name: "Tasks" }).click()
await window.getByRole("table", { name: "Tasks" }).getByText("smoke-hello:1").waitFor()

console.log("API Gateway REST: an API imported from OpenAPI, a method called, a stage, an API key")
await mainNav.getByRole("button", { name: "API Gateway REST", exact: true }).click()
await window.getByRole("heading", { name: "REST APIs", exact: true }).waitFor()
await window.getByRole("button", { name: "Import OpenAPI" }).click()
await window.getByRole("dialog").getByRole("button", { name: "Import", exact: true }).click()
await window.getByRole("heading", { name: "hello", exact: true }).waitFor()
// The first method opens on its own; its path parameter is a field of its own.
const helloMethod = window.getByRole("region", { name: "GET /hello/{name}" })
await helloMethod.getByLabel("name", { exact: true }).fill("smoke")
await helloMethod.getByRole("button", { name: "Test", exact: true }).click()
const restResponse = helloMethod.getByRole("region", { name: "Response" })
await restResponse.getByText("200", { exact: true }).waitFor()
await restResponse.getByText(/hello/).first().waitFor()
await shot("38-apigateway-rest")
await window.getByRole("button", { name: "Deploy", exact: true }).click()
await window.getByRole("dialog").getByRole("button", { name: "Deploy", exact: true }).click()
await window.getByRole("region", { name: "Notifications" }).getByText("Deployed to dev").waitFor()
await window.getByRole("tab", { name: "Stages" }).click()
await window
  .getByRole("table", { name: "Stages" })
  .getByText(/\/_aws\/execute-api\/\w+\/dev$/)
  .waitFor()
await mainNav.getByRole("button", { name: "API keys", exact: true }).click()
await window.getByRole("button", { name: "Create API key" }).click()
await window.getByRole("dialog").getByLabel("Name").fill("smoke-key")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("table", { name: "API keys" }).getByText("smoke-key").waitFor()

console.log("Load balancers: one a stack would make; its rules, the route tester, target health")
// The console reads load balancers; a stack makes them. These calls stand in for one.
async function callService(service, operation, input) {
  const envelope = await window.evaluate((params) => window.awsEmulatorUi.invoke("call", params), {
    instance: port,
    region: "us-east-1",
    service,
    operation,
    input,
  })
  assert.ok(envelope.ok, `${operation} failed: ${JSON.stringify(envelope.error)}`)
  return envelope.result.output
}
const smokeVpc = (await callService("ec2", "DescribeVpcs", {})).Vpcs[0].VpcId
const smokeSubnets = (
  await callService("ec2", "DescribeSubnets", { Filters: [{ Name: "vpc-id", Values: [smokeVpc] }] })
).Subnets.slice(0, 2).map((s) => s.SubnetId)
const smokeAlb = (
  await callService("elasticloadbalancingv2", "CreateLoadBalancer", {
    Name: "smoke-alb",
    Subnets: smokeSubnets,
  })
).LoadBalancers[0].LoadBalancerArn
const smokeGroup = (
  await callService("elasticloadbalancingv2", "CreateTargetGroup", {
    Name: "smoke-targets",
    Protocol: "HTTP",
    Port: 8080,
    VpcId: smokeVpc,
    TargetType: "ip",
  })
).TargetGroups[0].TargetGroupArn
await callService("elasticloadbalancingv2", "RegisterTargets", {
  TargetGroupArn: smokeGroup,
  Targets: [{ Id: "172.31.0.10", Port: 8080 }],
})
const smokeListener = (
  await callService("elasticloadbalancingv2", "CreateListener", {
    LoadBalancerArn: smokeAlb,
    Protocol: "HTTP",
    Port: 80,
    DefaultActions: [
      {
        Type: "fixed-response",
        FixedResponseConfig: { StatusCode: "404", MessageBody: "no route" },
      },
    ],
  })
).Listeners[0].ListenerArn
await callService("elasticloadbalancingv2", "CreateRule", {
  ListenerArn: smokeListener,
  Priority: 10,
  Conditions: [{ Field: "path-pattern", PathPatternConfig: { Values: ["/api/*"] } }],
  Actions: [{ Type: "forward", TargetGroupArn: smokeGroup }],
})
await mainNav.getByRole("button", { name: "ELB", exact: true }).click()
await window.getByRole("button", { name: "smoke-alb", exact: true }).click()
await window.getByRole("heading", { name: "smoke-alb", exact: true }).waitFor()
const smokeRules = window.getByRole("table", { name: "Rules of HTTP 80" })
await smokeRules.getByText("path is /api/*").waitFor()
await smokeRules.getByText(/fixed response 404/).waitFor()
await shot("39-elb")
// The route tester checks the rules in order and marks the one that acts.
await window.getByRole("tab", { name: "Route tester" }).click()
await window.getByLabel("Path").fill("/api/orders")
const checked = window.getByRole("list", { name: "Rules, in the order they're checked" })
const acting = checked.locator("li[aria-current=true]")
await acting.getByText("10", { exact: true }).waitFor()
await acting.getByText(/forward to/).waitFor()
await shot("39-elb-tester")
await mainNav.getByRole("button", { name: "Target groups", exact: true }).click()
await window
  .getByRole("table", { name: "Targets of smoke-targets" })
  .getByText("172.31.0.10:8080")
  .waitFor()

console.log(
  "EKS: a cluster with a node group a stack would make; how to connect, scaling, its update",
)
const eksTrust = (service) =>
  JSON.stringify({
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Principal: { Service: service }, Action: "sts:AssumeRole" }],
  })
const eksRole = (
  await callService("iam", "CreateRole", {
    RoleName: "smoke-eks-cluster",
    AssumeRolePolicyDocument: eksTrust("eks.amazonaws.com"),
  })
).Role.Arn
const nodeRole = (
  await callService("iam", "CreateRole", {
    RoleName: "smoke-eks-node",
    AssumeRolePolicyDocument: eksTrust("ec2.amazonaws.com"),
  })
).Role.Arn
await callService("eks", "CreateCluster", {
  name: "smoke-eks",
  roleArn: eksRole,
  resourcesVpcConfig: { subnetIds: smokeSubnets },
})
await mainNav.getByRole("button", { name: "EKS", exact: true }).click()
await window.getByRole("heading", { name: "EKS clusters" }).waitFor()
const eksRow = window.getByRole("row", { name: /smoke-eks/ })
await eksRow.getByText("ACTIVE", { exact: true }).waitFor()
await callService("eks", "CreateNodegroup", {
  clusterName: "smoke-eks",
  nodegroupName: "smoke-nodes",
  nodeRole,
  subnets: smokeSubnets,
  scalingConfig: { minSize: 1, desiredSize: 2, maxSize: 3 },
})
await eksRow.getByRole("button", { name: "smoke-eks", exact: true }).click()
await window.getByRole("heading", { name: "smoke-eks", exact: true }).waitFor()
await window.getByText(/aws eks update-kubeconfig --name smoke-eks --kubeconfig/).waitFor()
await shot("40-eks")
await window.getByRole("tab", { name: "Compute" }).click()
const smokeNodes = window.getByRole("region", { name: "Node group smoke-nodes" })
await smokeNodes.getByText("ACTIVE", { exact: true }).waitFor()
await smokeNodes.getByLabel("Desired").fill("3")
await smokeNodes.getByRole("button", { name: "Save scaling" }).click()
await window
  .getByRole("region", { name: "Notifications" })
  .getByText("Scaling smoke-nodes")
  .waitFor()
await window.getByRole("tab", { name: "Updates" }).click()
await window.getByRole("table", { name: "Updates" }).getByText("ConfigUpdate").waitFor()
await shot("40-eks-updates")

console.log(
  "Scheduler: a schedule into a queue, made here; its next runs; it fires; Run now; paused",
)
const scheduledQueue = (await callService("sqs", "CreateQueue", { QueueName: "smoke-scheduled" }))
  .QueueUrl
await mainNav.getByRole("button", { name: "Scheduler", exact: true }).click()
await window.getByRole("heading", { name: "Schedules", exact: true }).waitFor()
await window.getByRole("button", { name: "Create schedule" }).click()
const scheduleDialog = window.getByRole("dialog")
await scheduleDialog.getByLabel("Name").fill("smoke-schedule")
await scheduleDialog.getByRole("button", { name: "Every minute" }).click()
await scheduleDialog.getByText(/^every minute; next /).waitFor()
await scheduleDialog.getByRole("combobox", { name: "Target", exact: true }).click()
await window.getByRole("option", { name: "smoke-scheduled", exact: true }).click()
await scheduleDialog.getByLabel("Input").fill('{"from": "smoke"}')
await scheduleDialog.getByRole("button", { name: "Create a role for Scheduler" }).click()
await scheduleDialog
  .getByRole("combobox", { name: "Role" })
  .getByText("emulator-ui-scheduler")
  .waitFor()
await scheduleDialog.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("table", { name: "Schedules" }).getByText("queue smoke-scheduled").waitFor()
await window.getByRole("button", { name: "smoke-schedule", exact: true }).click()
await window.getByRole("heading", { name: "smoke-schedule", exact: true }).waitFor()
assert.equal(
  await window.getByRole("list", { name: "Next runs" }).getByRole("listitem").count(),
  10,
)
await shot("41-scheduler")
// This release fires a rate schedule when it's made, then every period: the queue gets it.
const deadline = Date.now() + 90_000
let delivered = 0
while (delivered === 0 && Date.now() < deadline) {
  const attributes = await callService("sqs", "GetQueueAttributes", {
    QueueUrl: scheduledQueue,
    AttributeNames: ["ApproximateNumberOfMessages"],
  })
  delivered = Number(attributes.Attributes.ApproximateNumberOfMessages)
  if (delivered === 0) await new Promise((resolve) => setTimeout(resolve, 2000))
}
assert.ok(delivered > 0, "the schedule delivered nothing to smoke-scheduled in 90 s")
await window.getByRole("button", { name: "Run now" }).click()
await window
  .getByRole("region", { name: "Notifications" })
  .getByText("Sent the input to queue smoke-scheduled")
  .waitFor()
await window.getByRole("switch", { name: "Enabled" }).click()
await window.getByText("DISABLED", { exact: true }).waitFor()

console.log(
  "VPC: create a VPC with a subnet, an internet gateway and a default route; a security group rule",
)
await mainNav.getByRole("button", { name: "VPC", exact: true }).click()
await window.getByRole("heading", { name: "VPCs", exact: true }).waitFor()
await window.getByRole("button", { name: "Create VPC" }).click()
await window.getByRole("dialog").getByLabel("Name (optional)").fill("smoke-vpc")
await window.getByRole("dialog").getByLabel("IPv4 CIDR block").fill("10.20.0.0/16")
await window.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click()
// The VPC opens on its map, empty for now.
await window.getByText(/^No subnets yet\./).waitFor()
await window.getByRole("tab", { name: "Subnets" }).click()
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
// The subnet uses the main table, whose default route now goes to the gateway: public.
await window.getByRole("tab", { name: "Map" }).click()
const mapped = window.getByRole("listitem", { name: /^Subnet subnet-/ })
await mapped.getByText("Public", { exact: true }).waitFor()
await mapped.getByText(/\(main\) → igw-/).waitFor()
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
  "CloudFormation: a stack from the starter template; failures only, outputs copied, a filter",
)
await mainNav.getByRole("button", { name: "CloudFormation", exact: true }).click()
await window.getByRole("heading", { name: "Stacks", exact: true }).waitFor()
await window.getByRole("button", { name: "Create stack" }).click()
const stackDialog = window.getByRole("dialog")
await stackDialog.getByLabel("Stack name").fill("smoke-stack")
await stackDialog.getByRole("button", { name: "Validate" }).click()
await stackDialog.getByText("The template is valid.").waitFor()
// The coverage preview lists each resource type, from the release's catalog.
await stackDialog.getByRole("heading", { name: "Resource types in this template" }).waitFor()
assert.equal(await stackDialog.getByText(/can't tell which it creates/).count(), 0)
await stackDialog.getByRole("button", { name: "Create", exact: true }).click()
await window.getByRole("heading", { name: "smoke-stack", exact: true }).waitFor()
await window.getByText("CREATE_COMPLETE", { exact: true }).first().waitFor()
// Nothing failed, so failures only leaves no event, and no likely cause is named.
await window.getByRole("switch", { name: "Failures only" }).click()
assert.equal(await window.getByRole("table", { name: "Stack events" }).getByRole("row").count(), 1)
assert.equal(await window.getByText(/likely cause/).count(), 0)
await window.getByRole("tab", { name: "Outputs" }).click()
await window.getByRole("cell", { name: "QueueUrl", exact: true }).waitFor()
await window.getByRole("button", { name: "Copy the value of QueueUrl" }).waitFor()
await shot("48-cloudformation")
await window.getByRole("tab", { name: "Resources" }).click()
// A filter by type hides the queue; cleared, it is back.
await window.getByLabel("Filter stack resources").fill("AWS::SNS")
await window.getByRole("cell", { name: "AWS::SNS::Topic" }).waitFor()
assert.equal(await window.getByRole("button", { name: /smoke-stack-Queue-/ }).count(), 0)
await window.getByLabel("Filter stack resources").fill("")
await window.getByRole("button", { name: /smoke-stack-Queue-/ }).click()
await window.getByRole("heading", { name: /^smoke-stack-Queue-/ }).waitFor()

console.log("deploy a CDK app: strip its custom resource, deploy, deploy again with confirmation")
// The folder dialogs are native: answer them here, the test assembly first,
// then an empty folder for the stripped copy.
const assemblyFolder = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../engine/test/testdata/assembly",
)
const strippedFolder = mkdtempSync(join(tmpdir(), "aws-emulator-ui-smoke-stripped-"))
await app.evaluate(
  ({ dialog }, folders) => {
    const answers = [...folders]
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [answers.shift()] })
  },
  [assemblyFolder, strippedFolder],
)
await mainNav.getByRole("button", { name: "CloudFormation", exact: true }).click()
await mainNav.getByRole("button", { name: "Deploy", exact: true }).click()
await window.getByRole("heading", { name: "Deploy a CDK app" }).waitFor()
await window.getByRole("button", { name: "Choose assembly" }).click()
await window
  .getByRole("table", { name: "Custom resources" })
  .getByRole("cell", { name: "Greeting", exact: true })
  .waitFor()
await window.getByRole("button", { name: "Strip custom resources" }).click()
await window.getByText(strippedFolder).waitFor()
await window.getByText(/1 stack resource; 0 custom/).waitFor()
await window.getByRole("main").getByRole("button", { name: "Deploy", exact: true }).click()
await window
  .getByText("A successful deploy doesn't prove every stack resource exists")
  .waitFor({ timeout: 180_000 })
await window
  .getByText(/^https:\/\/127\.0\.0\.1:\d+\/000000000000\/AwsEmulatorUiTestStack-Queue-/)
  .waitFor()
await shot("42-deploy")
await window.getByRole("main").getByRole("button", { name: "Deploy", exact: true }).click()
await window.getByText("Confirm the update").waitFor()
// A confirmation is for the region its stacks were checked in: another region asks again.
await chooseRegion("us-east-1", "eu-west-1")
await window.getByRole("main").getByRole("button", { name: "Deploy", exact: true }).waitFor()
assert.equal(await window.getByRole("button", { name: "Update existing stacks" }).count(), 0)
await chooseRegion("eu-west-1", "us-east-1")
await window.getByRole("main").getByRole("button", { name: "Deploy", exact: true }).click()
await window.getByText("Confirm the update").waitFor()
await window.getByRole("button", { name: "Update existing stacks" }).click()
await window.getByRole("alertdialog").getByRole("button", { name: "Update stacks" }).click()
await window
  .getByText("A successful deploy doesn't prove every stack resource exists")
  .waitFor({ timeout: 180_000 })

console.log("S3's generic console, built from its model alone, lists the bucket")
await catalogEntry.click()
await s3Card.click()
await window.getByRole("button", { name: "Open the generic console" }).click()
await window.getByRole("heading", { name: "S3 console" }).waitFor()
await window
  .getByRole("navigation", { name: "Things" })
  .getByRole("button", { name: "Bucket", exact: true })
  .click()
await window
  .getByRole("table", { name: "Bucket items" })
  .getByText("smoke-bucket", { exact: true })
  .waitFor()
// AWS's docs for the group: ListBuckets', from the model. Its first paragraph is
// a note on directory buckets; the rest shows when asked.
const bucketDocs = window.getByRole("region", { name: "Bucket documentation" })
const allBucketDocs = bucketDocs.getByText(/Returns a list of all buckets/)
assert.equal(await allBucketDocs.count(), 0)
await bucketDocs.getByRole("button", { name: "Show all of ListBuckets's documentation" }).click()
await allBucketDocs.waitFor()
// The left panel shows it under S3's Operations, where its link is, not Catalog.
const s3Pages = mainNav.locator("#nav-s3-pages")
const s3Operations = s3Pages.getByRole("button", { name: "Operations", exact: true })
assert.equal(await s3Operations.getAttribute("aria-current"), "page")
assert.equal(await s3Pages.getByRole("button", { name: "Console", exact: true }).count(), 0)
assert.equal(await catalogEntry.getAttribute("aria-current"), null)
await shot("43-generic-console")

console.log(
  "the left panel groups the enabled services into categories and scrolls within the window",
)
assert.deepEqual(await mainNav.getByRole("heading").allTextContents(), usedCategories)
const panel = await mainNav.evaluate((nav) => {
  const area = nav.parentElement.getBoundingClientRect()
  return { bottom: Math.round(area.bottom), height: innerHeight }
})
assert.ok(
  panel.bottom <= panel.height,
  `the panel ends at ${panel.bottom}, below the window (${panel.height})`,
)
await mainNav.getByRole("button", { name: "CloudFormation", exact: true }).scrollIntoViewIfNeeded()
await shot("44-nav-categories")

console.log("collapse every service in the left panel, then expand SQS again")
await mainNav.getByRole("button", { name: "SQS", exact: true }).click()
const queuesEntry = mainNav.getByRole("button", { name: "Queues", exact: true })
await queuesEntry.waitFor()
await mainNav.getByRole("button", { name: "Collapse SQS" }).click()
await queuesEntry.waitFor({ state: "detached" })
assert.equal(await mainNav.getByRole("button", { name: /^Collapse / }).count(), 0)
await shot("45-nav-collapsed")
await mainNav.getByRole("button", { name: "Expand SQS" }).click()
await queuesEntry.waitFor()

console.log("open SQS's generic console through Operations in the left panel")
await mainNav
  .locator("#nav-sqs-pages")
  .getByRole("button", { name: "Operations", exact: true })
  .click()
await window.getByRole("button", { name: "Open the generic console" }).click()
await window.getByRole("heading", { name: "SQS console" }).waitFor()
await shot("46-generic-console-from-nav")

console.log("see the instance's log")
await window.getByRole("button", { name: answering(port) }).click()
await window.getByRole("menuitem", { name: "Manage instances" }).click()
await window
  .getByRole("log")
  .getByText(/AWS Emulator UI: starting/)
  .waitFor()
console.log("the instance runs as a process")
await window.getByText("a process (the aws-emulator on your PATH)", { exact: true }).waitFor()
await shot("47-instances")

// Asked for (SMOKE_CONTAINER=1): its first start builds the image, which
// downloads the release's package.
const containerPort = String(Number(port) + 2)
if (process.env.SMOKE_CONTAINER === "1") {
  console.log(`start an instance in a container on port ${containerPort}`)
  await startInstance(window, containerPort, "container")
  await window.getByRole("button", { name: answering(containerPort) }).click()
  await window.getByRole("menuitem", { name: "Manage instances" }).click()
  await window.getByText("a container (Docker)", { exact: true }).first().waitFor()
  await shot("47-container-instance")
}

console.log("quit, which stops the instance")
await app.close()
assert.equal(await listening(Number(port)), false, `port ${port} still answers after quitting`)
if (process.env.SMOKE_CONTAINER === "1") {
  assert.ok(
    await closesWithin(Number(containerPort), 30_000),
    `port ${containerPort} still answers 30 s after quitting`,
  )
}

// Killed outright, Electron can't clean up. The emulator's watchdog sees its
// pipe from the app close and stops the emulator anyway.
const killPort = String(Number(port) + 1)
console.log(`start an instance on port ${killPort}, then kill Electron with SIGKILL`)
const killed = await launchApp("the app, to be killed")
await startInstance(killed.window, killPort)
// The enabled services are remembered across runs of the app.
const relaunchedNav = killed.window.getByRole("navigation", { name: "Main" })
await relaunchedNav
  .getByRole("region", { name: "Application Integration" })
  .getByRole("button", { name: "SQS", exact: true })
  .waitFor()
assert.deepEqual(await relaunchedNav.getByRole("heading").allTextContents(), usedCategories)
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
