import react from "@vitejs/plugin-react";
import type { UserConfig } from "vite";
import { SECURITY_HEADERS } from "./packages/core/server/app.ts";

/** One API server runs all sites in development. Passing the host through keeps /api on each site's own origin. */
const proxy = { "/api": { target: "http://localhost:8800", changeOrigin: false } };

export const appConfig = (port: number): UserConfig => ({
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false },
  server: { port, strictPort: true, proxy },
  // `vite preview` shows the real build under the live security headers.
  preview: { port, strictPort: true, proxy, headers: SECURITY_HEADERS },
});
