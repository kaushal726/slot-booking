// Builds one product: the web app into dist/, and its API into dist/_worker.js (Cloudflare Pages runs that file).
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { appDir } from "./apps.mjs";

const dir = appDir(process.argv[2]);
execFileSync("npx", ["vite", "build", "--logLevel", "warn"], { cwd: dir, stdio: "inherit" });
await build({ entryPoints: [`${dir}/worker.ts`], outfile: `${dir}/dist/_worker.js`, bundle: true, format: "esm", target: "es2023", platform: "browser", conditions: ["workerd", "worker", "browser"], minify: true, logLevel: "warning" });
console.log(`Built ${process.argv[2]}`);
