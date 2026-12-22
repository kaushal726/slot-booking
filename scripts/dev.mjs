// Runs one product on this computer: the API on the real build, and the web app with live reload in front of it.
import { execFileSync, spawn } from "node:child_process";
import { APPS, appDir, localState, ROOT } from "./apps.mjs";

const name = process.argv[2];
const dir = appDir(name);
execFileSync("node", [`${ROOT}scripts/build.mjs`, name], { stdio: "inherit" });
execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", localState(name)], { cwd: dir, stdio: "ignore", env: { ...process.env, CI: "1" } });
const children = [
  spawn("npx", ["wrangler", "pages", "dev", "dist", "--port", String(APPS[name].apiPort), "--persist-to", localState(name)], { cwd: dir, stdio: "inherit" }),
  spawn("npx", ["vite"], { cwd: dir, stdio: "inherit" }),
];
const stop = () => { for (const child of children) child.kill(); };
for (const child of children) child.on("exit", stop);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
