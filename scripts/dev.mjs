// Runs all the sites on this computer, with live reload, on one shared local database.
import { execFileSync, spawn } from "node:child_process";
import { APPS, appDir, ROOT } from "./apps.mjs";

const local = ["--config", `${ROOT}scripts/local/wrangler.toml`, "--persist-to", `${ROOT}.wrangler/local`];
execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", ...local], { cwd: ROOT, stdio: "ignore", env: { ...process.env, CI: "1" } });
const children = [
  spawn("npx", ["wrangler", "dev", "--port", "8800", ...local], { cwd: ROOT, stdio: ["ignore", "inherit", "inherit"] }),
  ...Object.keys(APPS).map((name) => spawn("npx", ["vite"], { cwd: appDir(name), stdio: ["ignore", "inherit", "inherit"] })),
];
const stop = () => { for (const child of children) child.kill(); };
for (const child of children) child.on("exit", stop);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
