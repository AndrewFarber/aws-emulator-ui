// Opens the app and checks it starts: the window draws the UI, the engine
// answers (the instance alert shows), and, when nothing here can start an
// instance, the app says what to install and the start button is off. Then it
// quits. For packages the full smoke test (smoke.mjs) can't drive: macOS and
// Windows in CI, which have no aws-emulator and can't run its Linux container.
//
// Environment:
//   ELECTRON_PATH              the Electron binary, or the packaged app's executable
//   SMOKE_APP_DIR              optional app folder (default: src/desktop), such as a
//                              package's resources/app
//   EMU_UI_RENDERER_DIR        the built UI, when the app folder has none (renderer/)
//   SMOKE_SCREENSHOTS          optional folder for its screenshot, and on Windows the
//                              app's output (app-output.log)
//   SMOKE_EXPECT_CANNOT_START  optional: 1 when nothing here can start an instance
//   SMOKE_APP_PATH             optional PATH for the app (default: this one's)
//
// It runs with a temporary HOME (and the app data folders inside it), so it
// never touches the person's own.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { createWriteStream, mkdirSync, mkdtempSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { chromium, _electron as electron } from "playwright-core"

const appDir = process.env.SMOKE_APP_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..")
const executablePath = process.env.ELECTRON_PATH
const screenshots = process.env.SMOKE_SCREENSHOTS
const timeout = 60_000
assert.ok(executablePath, "ELECTRON_PATH is required")

const home = mkdtempSync(join(tmpdir(), "aws-emulator-ui-launch-"))
if (screenshots) mkdirSync(screenshots, { recursive: true })

// On Linux, X11 so it draws on Xvfb's display (see smoke.mjs).
const platformArgs = process.platform === "linux" ? ["--ozone-platform=x11"] : []

const env = {
  ...process.env,
  // Where each platform keeps the app's data: all inside the temporary HOME.
  HOME: home,
  USERPROFILE: home,
  APPDATA: join(home, "AppData", "Roaming"),
  LOCALAPPDATA: join(home, "AppData", "Local"),
  XDG_CONFIG_HOME: join(home, ".config"),
  XDG_CACHE_HOME: join(home, ".cache"),
  WAYLAND_DISPLAY: "",
  // The PATH the app gets, when given: one without aws-emulator, say.
  ...(process.env.SMOKE_APP_PATH === undefined ? {} : { PATH: process.env.SMOKE_APP_PATH }),
}
// Windows finds the app's data folder through these, and Electron fails
// ("Failed to get 'userData' path") when it doesn't exist.
mkdirSync(env.APPDATA, { recursive: true })
mkdirSync(env.LOCALAPPDATA, { recursive: true })

/** A free TCP port on 127.0.0.1, for Chromium's remote debugging. */
async function freePort() {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

/**
 * Windows, when the app never answered: prints the titles of its process
 * tree's windows and saves a screenshot of the desktop (desktop.png), since an
 * error in the main process shows only in a dialog there, not on stderr.
 */
function showDesktop(pid) {
  const screenshot = join(screenshots ?? home, "desktop.png")
  const script = `
    $ids = @(${pid}) + @(Get-CimInstance Win32_Process -Filter "ParentProcessId = ${pid}" |
      ForEach-Object { $_.ProcessId })
    Get-Process -Id $ids -ErrorAction SilentlyContinue |
      ForEach-Object { "window of $($_.ProcessName) ($($_.Id)): '$($_.MainWindowTitle)'" }
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $bitmap = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
    $bitmap.Save('${screenshot}')
    "desktop screenshot: ${screenshot}"
  `
  spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], {
    stdio: "inherit",
  })
}

/** Linux and macOS: Playwright's own Electron launch. */
async function launchWithPlaywright() {
  const app = await electron.launch({
    executablePath,
    args: [...platformArgs, appDir],
    env,
    timeout,
  })
  const window = await app.firstWindow()
  return { window, close: () => app.close() }
}

/**
 * Windows: starts the app itself and connects to Chromium's remote debugging
 * port. Playwright's Electron launch waits for Chromium's "DevTools listening
 * on" line on stderr, which it never saw from the packaged app on Windows
 * (Node's own line it did), and timed out with the app still running.
 */
async function launchOnWindows() {
  const port = await freePort()
  const endpoint = `http://127.0.0.1:${port}`
  const logPath = join(screenshots ?? home, "app-output.log")
  const log = createWriteStream(logPath)
  const child = spawn(executablePath, [`--remote-debugging-port=${port}`, appDir], {
    // Electron's and Chromium's own logging, to stderr.
    env: { ...env, ELECTRON_ENABLE_LOGGING: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  })
  child.stdout.pipe(log)
  child.stderr.pipe(log)
  let exit
  child.on("exit", (code, signal) => {
    exit = signal ?? code
  })
  // The whole process tree: the app's GPU and renderer processes too.
  const stop = () => spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"])

  console.log(`wait for Chromium's remote debugging on ${endpoint}`)
  const deadline = Date.now() + timeout
  for (;;) {
    if (exit !== undefined) {
      throw new Error(`the app exited (${exit}) before it answered; its output: ${logPath}`)
    }
    if (Date.now() > deadline) {
      showDesktop(child.pid)
      stop()
      throw new Error(
        `Chromium's remote debugging never answered on ${endpoint}, so the main process ` +
          `didn't reach ready; its output: ${logPath}`,
      )
    }
    const answered = await fetch(`${endpoint}/json/version`).then(
      (response) => response.ok,
      () => false,
    )
    if (answered) break
    await sleep(500)
  }

  try {
    const browser = await chromium.connectOverCDP(endpoint, { timeout })
    const context = browser.contexts()[0]
    const window = context.pages()[0] ?? (await context.waitForEvent("page", { timeout }))
    const close = async () => {
      await browser.close()
      stop()
    }
    return { window, close }
  } catch (error) {
    stop()
    throw error
  }
}

console.log(`launch ${executablePath}`)
const app = process.platform === "win32" ? await launchOnWindows() : await launchWithPlaywright()

try {
  const window = app.window
  window.setDefaultTimeout(timeout)

  console.log("the window draws the UI, and the engine answers")
  await window.getByText("No instance is running").waitFor()

  if (process.env.SMOKE_EXPECT_CANNOT_START === "1") {
    console.log("nothing here can start an instance: the app says what to install")
    await window
      .getByText(/install Docker Desktop and start it/)
      .first()
      .waitFor()
    const start = window.getByRole("button", { name: "Start instance" }).first()
    assert.equal(await start.isDisabled(), true, "the start button is off")
  }

  if (screenshots) await window.screenshot({ path: join(screenshots, "launch.png") })
  console.log("launch test passed")
} finally {
  await app.close()
}
