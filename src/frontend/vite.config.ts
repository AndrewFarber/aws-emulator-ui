import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

// The build lands inside the Go module, which embeds it into slipwork
// (internal/web). The Nix build sets SLIPWORK_WEB_OUT to build in place.
const outDir = resolve(
  import.meta.dirname,
  process.env.SLIPWORK_WEB_OUT ?? "../../internal/web/dist",
)

// Emptying outDir deletes the committed dist/.gitkeep that lets slipwork build
// without a frontend; put it back.
const keepDist: Plugin = {
  name: "slipwork-keep-dist",
  apply: "build",
  closeBundle() {
    writeFileSync(resolve(outDir, ".gitkeep"), "")
  },
}

export default defineConfig({
  plugins: [react(), tailwindcss(), keepDist],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
  build: {
    outDir,
    emptyOutDir: true,
    // Served from localhost, so one ~550 kB bundle is fine; split routes if it grows.
    chunkSizeWarningLimit: 1000,
  },
  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
    // `slipwork ui --dev` serves the API; it accepts this server's Host (--dev-host).
    // Set SLIPWORK_API when it runs on another port.
    proxy: {
      "/api": { target: process.env.SLIPWORK_API ?? "http://127.0.0.1:9296" },
    },
  },
})
