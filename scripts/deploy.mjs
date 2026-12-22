// Deploys one site to Cloudflare Pages. Refuses unless on a clean main branch with safe settings.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { APPS, appDir, ROOT } from "./apps.mjs";

const name = process.argv[2];
const dir = appDir(name);
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
const config = readFileSync(`${dir}/wrangler.toml`, "utf8");
const value = (key) => config.match(new RegExp(`^${key} = "(.*)"$`, "m"))?.[1] ?? "";
const problems = [
  git("branch", "--show-current") !== "main" && "Switch to the main branch first.",
  git("status", "--porcelain") !== "" && "Commit your changes first.",
  /DEV_AUTH/.test(config) && "Remove DEV_AUTH from wrangler.toml. It is for scripts/local only.",
  !value("PUBLIC_URL").startsWith("https://") && "Set PUBLIC_URL in wrangler.toml.",
  !value("GOOGLE_CLIENT_ID") && "Set GOOGLE_CLIENT_ID in wrangler.toml.",
  APPS[name].takesRequests && !value("TURNSTILE_SITE_KEY") && "Set TURNSTILE_SITE_KEY in wrangler.toml (the bot check on public requests).",
].filter(Boolean);
if (problems.length) {
  console.error(problems.map((problem) => `- ${problem}`).join("\n"));
  process.exit(1);
}
execFileSync("npm", ["run", "check"], { cwd: ROOT, stdio: "inherit" });
execFileSync("npx", ["wrangler", "pages", "deploy", "dist", "--branch", "main"], { cwd: dir, stdio: "inherit" });
