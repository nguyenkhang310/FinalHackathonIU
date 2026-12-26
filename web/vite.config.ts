import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
const at = (name: string) => fileURLToPath(new URL(name, import.meta.url));
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    // The 3D view is loaded only when it is opened.
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: { index: at("index.html"), show: at("show.html") },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5186,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:8786" },
  },
});
