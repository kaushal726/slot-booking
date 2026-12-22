import type { Context } from "hono";
import type { AppEnv } from "./env.ts";
import { ApiError, MESSAGES } from "./http.ts";
import { sha256Hex } from "./ids.ts";

interface Limit { action: string; max: number; windowMs: number }

/** One home or phone gets a whole IPv6 /64, so the last half is dropped; otherwise changing it would dodge every limit. */
export function networkOf(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return full.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, "").toLowerCase()).join(":");
}

const clientIp = (c: Context<AppEnv>) => networkOf(c.req.header("CF-Connecting-IP") ?? "local");

/** Counted in D1, so it holds across every Cloudflare location. The address is stored only as a hash. */
export async function limitByIp(c: Context<AppEnv>, limit: Limit): Promise<void> {
  const now = Date.now();
  const window = Math.floor(now / limit.windowMs);
  const key = await sha256Hex(`${limit.action}:${window}:${clientIp(c)}`);
  const row = await c.env.DB.prepare(
    "INSERT INTO rate_limits (key, hits, expires_at) VALUES (?1, 1, ?2) ON CONFLICT (key) DO UPDATE SET hits = hits + 1 RETURNING hits",
  ).bind(key, (window + 1) * limit.windowMs).first<{ hits: number }>();
  if ((row?.hits ?? 0) > limit.max) throw new ApiError(429, MESSAGES.tooMany, "rate_limited");
}

const READ_WINDOW_MS = 60_000;
const READ_MAX = 240;
const MAX_TRACKED = 5_000;
const reads = new Map<string, { hits: number; resetAt: number }>();

/** Cheap in-memory brake for public reads. It is per server instance, so it slows scrapers rather than counting exactly. */
export function limitPublicReads(c: Context<AppEnv>): void {
  const now = Date.now();
  const ip = clientIp(c);
  const entry = reads.get(ip);
  if (!entry || entry.resetAt <= now) {
    if (reads.size >= MAX_TRACKED) reads.clear();
    reads.set(ip, { hits: 1, resetAt: now + READ_WINDOW_MS });
    return;
  }
  entry.hits += 1;
  if (entry.hits > READ_MAX) throw new ApiError(429, MESSAGES.tooMany, "rate_limited");
}

/** Called at sign-in, so old rows are cleared without a scheduled job. */
export async function clearExpired(db: D1Database, now: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM rate_limits WHERE expires_at < ?1").bind(now),
    db.prepare("DELETE FROM sessions WHERE expires_at < ?1").bind(now),
  ]);
}
