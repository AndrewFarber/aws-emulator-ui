// The main process's security checks (src/guards.ts), under plain Node. The
// smoke test (smoke.mjs) checks the same rules end to end in Electron.

import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, test } from "node:test"

import { methodInfos } from "../../engine/src/protocol.ts"
import {
  assemblyRefusal,
  checkUploadPath,
  invokeRefusal,
  isAppPage,
  permissionAllowed,
  rendererFile,
  rendererMethods,
} from "../src/guards.ts"

const devUrl = "http://localhost:5173"

describe("isAppPage", () => {
  test("app:// pages under the app's own host are the app's", () => {
    assert.equal(isAppPage("app://aws-emulator-ui/", undefined), true)
    assert.equal(isAppPage("app://aws-emulator-ui/sqs/my-queue", undefined), true)
  })

  test("a host that only starts with the app's isn't the app's", () => {
    assert.equal(isAppPage("app://aws-emulator-ui.evil/", undefined), false)
    assert.equal(isAppPage("app://aws-emulator-uis/", undefined), false)
    assert.equal(isAppPage("app://aws-emulator-ui", undefined), false)
  })

  test("web pages aren't the app's, and the dev server counts only when given", () => {
    assert.equal(isAppPage("https://example.com/", undefined), false)
    assert.equal(isAppPage("http://localhost:5173/", undefined), false)
    assert.equal(isAppPage("http://localhost:5173/sqs/my-queue", devUrl), true)
    assert.equal(isAppPage("http://localhost:5174/", devUrl), false)
    assert.equal(isAppPage("not a url", devUrl), false)
  })
})

describe("permissionAllowed", () => {
  const appOnly = (url: string) => isAppPage(url, undefined)

  test("an app page may write to the clipboard", () => {
    assert.equal(
      permissionAllowed("clipboard-sanitized-write", "app://aws-emulator-ui/", appOnly),
      true,
    )
  })

  test("reading the clipboard, and every other permission, stays refused", () => {
    for (const permission of ["clipboard-read", "media", "notifications", "geolocation"]) {
      assert.equal(
        permissionAllowed(permission, "app://aws-emulator-ui/", appOnly),
        false,
        permission,
      )
    }
  })

  test("a page that isn't the app's may not even write to the clipboard", () => {
    assert.equal(
      permissionAllowed("clipboard-sanitized-write", "https://example.com/", appOnly),
      false,
    )
  })
})

describe("rendererMethods and invokeRefusal", () => {
  const allowed = rendererMethods()

  test("the renderer may call every method the protocol doesn't mark mainOnly", () => {
    for (const method of methodInfos()) {
      const refused = invokeRefusal(method.name, allowed)
      if (method.mainOnly) {
        assert.equal(refused?.ok, false, `${method.name} is mainOnly`)
      } else {
        assert.equal(refused, undefined, method.name)
      }
    }
  })

  test("methods taking paths are mainOnly, so the renderer is refused them", () => {
    for (const method of ["s3.upload", "s3.download", "assembly.deploy"] as const) {
      assert.deepEqual(invokeRefusal(method, allowed), {
        ok: false,
        error: { kind: "notFound", message: `the renderer may not call ${method}` },
      })
    }
  })
})

describe("assemblyRefusal", () => {
  const chosen = new Set(["/home/me/app/cdk.out", "/home/me/stripped"])

  test("folders chosen in the folder dialog may go ahead", () => {
    assert.equal(
      assemblyRefusal("assembly.check", { assembly: "/home/me/app/cdk.out" }, chosen),
      undefined,
    )
    assert.equal(
      assemblyRefusal(
        "assembly.strip",
        { assembly: "/home/me/app/cdk.out", destination: "/home/me/stripped" },
        chosen,
      ),
      undefined,
    )
  })

  test("a folder the person didn't choose is refused, as assembly or destination", () => {
    const refusedAssembly = assemblyRefusal("assembly.deploy", { assembly: "/etc" }, chosen)
    assert.equal(refusedAssembly?.ok, false)
    const refusedDestination = assemblyRefusal(
      "assembly.strip",
      { assembly: "/home/me/app/cdk.out", destination: "/home/me" },
      chosen,
    )
    assert.deepEqual(refusedDestination, {
      ok: false,
      error: { kind: "invalid", message: "use a folder chosen in the folder dialog" },
    })
  })

  test("a method that isn't an assembly method is refused, even with a chosen folder", () => {
    const refused = assemblyRefusal("s3.upload", { assembly: "/home/me/app/cdk.out" }, chosen)
    assert.equal(refused?.ok, false)
    if (refused && !refused.ok) {
      assert.equal(refused.error.kind, "notFound")
    }
  })
})

describe("files on disk", () => {
  const root = mkdtempSync(join(tmpdir(), "aws-emulator-ui-guards-"))
  const renderer = join(root, "renderer")
  mkdirSync(join(renderer, "assets"), { recursive: true })
  writeFileSync(join(renderer, "index.html"), "<!doctype html>")
  writeFileSync(join(renderer, "assets", "app.js"), "")
  writeFileSync(join(root, "secret.txt"), "not for the renderer")
  after(() => rmSync(root, { recursive: true, force: true }))

  test("rendererFile serves the renderer's files", async () => {
    assert.equal(await rendererFile(renderer, "/assets/app.js"), join(renderer, "assets", "app.js"))
  })

  test("rendererFile answers a route, a path with no extension, with index.html", async () => {
    assert.equal(await rendererFile(renderer, "/sqs/my-queue"), join(renderer, "index.html"))
  })

  test("rendererFile serves nothing for a missing file with an extension", async () => {
    assert.equal(await rendererFile(renderer, "/assets/missing.js"), undefined)
  })

  test("rendererFile never serves a file outside the renderer's folder", async () => {
    assert.equal(await rendererFile(renderer, "/../secret.txt"), undefined)
    assert.equal(await rendererFile(renderer, "/assets/../../secret.txt"), undefined)
    // A sibling folder whose name starts with the root's isn't inside it.
    mkdirSync(`${renderer}-other`, { recursive: true })
    writeFileSync(join(`${renderer}-other`, "x.js"), "")
    assert.equal(await rendererFile(renderer, "/../renderer-other/x.js"), undefined)
  })

  test("checkUploadPath takes only an absolute path to a regular file", async () => {
    assert.equal(await checkUploadPath(join(root, "secret.txt")), undefined)
    assert.equal(await checkUploadPath("secret.txt"), "the file has no absolute path")
    assert.equal(await checkUploadPath(undefined), "the file has no absolute path")
    assert.equal(await checkUploadPath(renderer), `${renderer} is not a regular file`)
    assert.equal(
      await checkUploadPath(join(root, "missing")),
      `${join(root, "missing")} can't be read`,
    )
  })
})
