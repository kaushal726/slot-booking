import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** `takesRequests`: strangers can send something there, so it needs the bot check. */
export const APPS = {
  badminton: { port: 5301, takesRequests: true },
  turf: { port: 5302, takesRequests: true },
  admin: { port: 5303, takesRequests: false },
};

export function appDir(name) {
  if (!Object.hasOwn(APPS, name ?? "")) {
    console.error(`Pick one: ${Object.keys(APPS).join(", ")}`);
    process.exit(1);
  }
  return `${ROOT}apps/${name}`;
}
