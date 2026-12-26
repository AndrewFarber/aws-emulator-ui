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
//   SMOKE_SCREENSHOTS          optional folder for its screenshot
//   SMOKE_EXPECT_CANNOT_START  optional: 1 when nothing here can start an instance
//   SMOKE_APP_PATH             optional PATH for the app (default: this one's)
//
// It runs with a temporary HOME (and the app data folders inside it), so it
// never touches the person's own.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { _electron as electron } from "playwright-core"

const appDir = process.env.SMOKE_APP_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..")
const screenshots = process.env.SMOKE_SCREENSHOTS
const timeout = 60_000
assert.ok(process.env.ELECTRON_PATH, "ELECTRON_PATH is required")

const home = mkdtempSync(join(tmpdir(), "aws-emulator-ui-launch-"))
if (screenshots) mkdirSync(screenshots, { recursive: true })

// On Linux, X11 so it draws on Xvfb's display (see smoke.mjs).
const platformArgs = process.platform === "linux" ? ["--ozone-platform=x11"] : []

console.log(`launch ${process.env.ELECTRON_PATH}`)
const app = await electron.launch({
  executablePath: process.env.ELECTRON_PATH,
  args: [...platformArgs, appDir],
  env: {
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
  },
  timeout,
})

try {
  const window = await app.firstWindow()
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
