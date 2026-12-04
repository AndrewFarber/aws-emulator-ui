// Bundles the main process and the preload script with esbuild. The renderer
// (src/frontend) is built by Vite. Electron loads CommonJS for both.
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
