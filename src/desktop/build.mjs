// Bundles the main process (with the engine), the preload script, the engine's
// watchdog and its deploy worker with esbuild, and copies the CDK toolkit (with
// its dependencies) and the engine's catalogs next to them. The renderer
// (src/frontend) is built by Vite. Electron loads CommonJS.
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs"
import { join } from "node:path"
import { build } from "esbuild"

const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["electron"],
  sourcemap: true,
  logLevel: "info",
}

await build({ ...common, entryPoints: ["src/main.ts"], outfile: "dist/main.cjs" })
await build({ ...common, entryPoints: ["src/preload.ts"], outfile: "dist/preload.cjs" })
// Run by Electron as plain Node, so it must stand alone.
await build({
  ...common,
  entryPoints: ["../engine/src/instances/watchdog.ts"],
  outfile: "dist/watchdog.cjs",
})

// Run by Electron as plain Node for each deployment. The CDK toolkit reads its
// own files (its bootstrap template, its data) next to its code, so it isn't
// bundled: it is copied, with what it needs, into dist/node_modules.
const toolkit = "@aws-cdk/toolkit-lib"
await build({
  ...common,
  entryPoints: ["../engine/src/cdk/deploy-worker.ts"],
  outfile: "dist/deploy-worker.cjs",
  external: [...common.external, toolkit],
})
rmSync("dist/node_modules", { recursive: true, force: true })
for (const name of dependencyClosure(toolkit, "../engine/node_modules")) {
  cpSync(join("../engine/node_modules", name), join("dist/node_modules", name), {
    recursive: true,
    dereference: true,
  })
}

// Loaded at runtime, one service at a time, so not bundled. src/engine/catalogs
// links into /nix/store (`just dev-catalog-install`, or the Nix build), whose folders
// are read-only: each file is copied into folders made here, so the next build
// can remove them.
rmSync("dist/catalogs", { recursive: true, force: true })
for (const release of readdirSync("../engine/catalogs")) {
  mkdirSync(join("dist/catalogs", release), { recursive: true })
  for (const name of readdirSync(join("../engine/catalogs", release))) {
    copyFileSync(join("../engine/catalogs", release, name), join("dist/catalogs", release, name))
  }
}

// The image a container instance runs, which the engine builds with Docker on
// first use: its Dockerfile and entrypoint (executable), and the release it runs,
// src/engine/release.json, beside them.
rmSync("dist/container", { recursive: true, force: true })
cpSync("../engine/container", "dist/container", { recursive: true })
copyFileSync("../engine/release.json", "dist/container/release.json")

// The window's icon (the taskbar's, and the window switcher's), which createWindow reads.
cpSync("assets/window-icon.png", "dist/window-icon.png")

/** A package and every package it depends on, by name, from a node_modules folder. */
function dependencyClosure(root, modules) {
  const found = new Set()
  const visit = (name) => {
    if (found.has(name) || !existsSync(join(modules, name, "package.json"))) {
      return
    }
    found.add(name)
    const manifest = JSON.parse(readFileSync(join(modules, name, "package.json"), "utf8"))
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
      visit(dependency)
    }
  }
  visit(root)
  return [...found].sort()
}
