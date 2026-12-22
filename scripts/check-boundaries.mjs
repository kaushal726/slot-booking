// Keeps the architecture honest: packages never import modules or apps, modules never import each other or apps,
// browser code never imports server code, and a few risky shortcuts are banned.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { ROOT } from "./apps.mjs";

const files = ["apps", "modules", "packages"].flatMap((top) =>
  readdirSync(join(ROOT, top), { recursive: true }).map((file) => join(top, file)).filter((file) => /\.tsx?$/.test(file) && !/(^|\/)(dist|node_modules)\//.test(file)));
const BANNED = [[/dangerouslySetInnerHTML|\.innerHTML\s*=|\beval\(|new Function\(/, "unsafe HTML or code execution"], [/console\.log\(/, "leftover console.log"], [/:\s*any\b|as any\b/, "`any`"]];
const layer = (file) => file.split("/");
const problems = [];

for (const file of files) {
  const text = readFileSync(join(ROOT, file), "utf8");
  const [top, unit] = layer(file);
  const isBrowser = /\/(web|src)\//.test(file);
  for (const [pattern, reason] of BANNED) if (pattern.test(text)) problems.push(`${file}: ${reason}`);
  for (const [, target] of text.matchAll(/from "(\.[^"]+)"/g)) {
    const to = relative(ROOT, join(ROOT, dirname(file), target));
    const [toTop, toUnit] = layer(to);
    if (top === "packages" && toTop !== "packages") problems.push(`${file}: a package can't import ${to}`);
    if (top === "modules" && (toTop === "apps" || (toTop === "modules" && toUnit !== unit))) problems.push(`${file}: a module can't import ${to}`);
    if (isBrowser && to.includes("/server/")) problems.push(`${file}: browser code can't import ${to}`);
    if (file.includes("/shared/") && /\/(server|web)\//.test(to)) problems.push(`${file}: shared code can't import ${to}`);
  }
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`Boundaries OK (${files.length} files)`);
