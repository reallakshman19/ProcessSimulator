import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base './' ensures static hosting works identically at root or nested subpaths (/repo-name/).
// Single-threaded Rust WASM avoids SharedArrayBuffer so no COOP/COEP headers are required.
export default defineConfig({
  base: "./",
  plugins: [react()],
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["motion-wasm"],
  },
  build: {
    target: "es2022",
    outDir: "dist",
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three") || id.includes("node_modules/@react-three")) return "vendor_three";
          if (id.includes("node_modules/react") || id.includes("node_modules/react-dom") || id.includes("node_modules/zustand")) return "vendor_react";
          return undefined;
        },
      },
    },
  },
});
