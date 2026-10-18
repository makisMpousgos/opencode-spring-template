import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The API is served by the Fastify backend (default 127.0.0.1:4173). In dev the
// Vite server proxies /api to it so the frontend can use relative /api URLs.
const apiPort = process.env.WORKFLOW_STUDIO_PORT ?? "4173";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
