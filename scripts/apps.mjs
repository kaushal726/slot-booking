import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const APPS = { badminton: { apiPort: 8801 }, turf: { apiPort: 8802 } };

export function appDir(name) {
  if (!Object.hasOwn(APPS, name ?? "")) {
    console.error(`Pick one: ${Object.keys(APPS).join(", ")}`);
    process.exit(1);
  }
  return `${ROOT}apps/${name}`;
}

/** Each product keeps its own local database, because two local servers can't share one file. On Cloudflare they share one. */
export const localState = (name) => `${ROOT}.wrangler/state-${name}`;
