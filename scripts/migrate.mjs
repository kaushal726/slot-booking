// Applies database changes on Cloudflare. Both products share that database, so this runs once.
// The local databases are updated by `npm run dev:...`.
import { spawnSync } from "node:child_process";
import { appDir } from "./apps.mjs";

process.exit(spawnSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--remote"], { cwd: appDir("turf"), stdio: "inherit" }).status ?? 1);
