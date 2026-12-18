import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// The build lands where the desktop app serves it from (src/desktop/renderer).
// The Nix build sets SLIPWORK_WEB_OUT to build in place.
const outDir = resolve(import.meta.dirname, process.env.SLIPWORK_WEB_OUT ?? "../desktop/renderer")

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
  build: {
    outDir,
    emptyOutDir: true,
    // Loaded from disk by the desktop app, so one ~600 kB bundle is fine.
    chunkSizeWarningLimit: 1000,
  },
  server: {
    // The UI imports the engine's protocol types from src/engine.
    fs: { allow: [resolve(import.meta.dirname, "..")] },
    host: "localhost",
    port: 5173,
    // The desktop app loads this in development (SLIPWORK_DEV_URL).
    strictPort: true,
  },
})
