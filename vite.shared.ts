import react from "@vitejs/plugin-react";
import type { UserConfig } from "vite";

/** The API runs on its own port in development; the dev server passes /api to it so both share one origin. */
export const appConfig = (webPort: number, apiPort: number): UserConfig => ({
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false },
  server: { port: webPort, strictPort: true, proxy: { "/api": { target: `http://localhost:${apiPort}`, changeOrigin: false } } },
});
