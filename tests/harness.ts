import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import { createAdminApi, createApi } from "../packages/core/server/app.ts";
import type { Env } from "../packages/core/server/env.ts";
import { addDays, localDate } from "../packages/core/shared/time.ts";
import { bookingModule } from "../modules/booking/server/index.ts";
import type { BookingDetail, Setup } from "../modules/booking/shared/types.ts";

export const ORIGIN = "http://localhost";
export const TZ = "Asia/Kolkata";
export const ADMIN = "admin@slot.test";
export const TEST_PRODUCTS = ["badminton", "turf"].map((id) => ({ id, name: id, url: `https://${id}.example` }));
export const today = () => localDate(Date.now(), TZ);
export const inDays = (days: number) => addDays(today(), days);
export const at = (hour: number, minute = 0) => hour * 60 + minute;

const MIGRATIONS = fileURLToPath(import.meta.resolve("../packages/db/migrations/"));
const TEST_CONFIG = fileURLToPath(import.meta.resolve("./wrangler.test.toml"));

/** Splits a migration into statements, keeping trigger bodies whole. */
function statements(sql: string): string[] {
  const out: string[] = [];
  let current = "";
  for (const line of sql.split("\n")) {
    if (line.trim().startsWith("--")) continue;
    current += `${line}\n`;
    const isTrigger = /^\s*CREATE TRIGGER/.test(current);
    if (line.trim().endsWith(";") && (!isTrigger || /END;\s*$/.test(current))) {
      out.push(current.trim());
      current = "";
    }
  }
  return out;
}

export interface Reply<T = any> { status: number; body: T; headers: Headers }
export interface Client {
  get: <T = any>(path: string) => Promise<Reply<T>>;
  send: <T = any>(method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<Reply<T>>;
  post: <T = any>(path: string, body?: unknown) => Promise<Reply<T>>;
}

export async function startWorld(product = "turf", overrides: Partial<Env> = {}) {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: TEST_CONFIG, persist: false });
  const db = proxy.env.DB;
  for (const file of readdirSync(MIGRATIONS).sort()) await db.batch(statements(readFileSync(`${MIGRATIONS}/${file}`, "utf8")).map((sql) => db.prepare(sql)));
  const env = { DB: db, DEV_AUTH: "1", PLATFORM_ADMIN_EMAILS: ADMIN, ...overrides } as Env;
  const api = createApi({ product, modules: [bookingModule] });
  const adminApi = createAdminApi({ products: TEST_PRODUCTS, modules: [bookingModule] });

  const client = (cookie = "", ip = "10.0.0.1", target = api): Client => {
    const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const response = await target.request(`${ORIGIN}/api${path}`, {
        method,
        headers: { "CF-Connecting-IP": ip, ...(cookie ? { Cookie: cookie } : {}), ...(method === "GET" ? {} : { Origin: ORIGIN, "Content-Type": "application/json" }), ...headers },
        ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
      }, env);
      const text = await response.text();
      let parsed: any = text;
      try { parsed = JSON.parse(text); } catch { /* CSV */ }
      return { status: response.status, body: parsed, headers: response.headers };
    };
    return { get: (path) => call("GET", path), send: call, post: (path, body) => call("POST", path, body) };
  };

  const login = async (email: string, target = api): Promise<Client & { cookie: string }> => {
    const reply = await client("", `login-${email}`, target).post("/auth/dev", { email });
    const cookie = reply.headers.get("set-cookie")?.split(";")[0] ?? "";
    if (reply.status !== 200 || !cookie) throw new Error(`Login failed: ${JSON.stringify(reply.body)}`);
    return { ...client(cookie, `ip-${email}`, target), cookie };
  };

  const admin = await login(ADMIN, adminApi);

  /** A venue with a turf that splits in two, open 6 AM to 2 AM. */
  const makeShop = async (slug: string, ownerEmail = `${slug}@owner.test`) => {
    const created = await admin.post<{ id: string }>("/platform/shops", { product, ownerEmail, plan: { trialDays: 30 } });
    if (created.status !== 201) throw new Error(JSON.stringify(created.body));
    const owner = await login(ownerEmail);
    const base = `/shops/${created.body.id}`;
    // The link name comes from the venue name, so the name is the slug here.
    await owner.send("PUT", `${base}/profile`, { name: slug, phone: "9876543210", address: "", about: "" });
    await owner.post(`${base}/booking/resources`, { name: "Full", ratePaise: 200_000, halves: { names: ["Half A", "Half B"], ratePaise: 120_000 } });
    await owner.send("PUT", `${base}/booking/settings`, { slotMinutes: 60, holdMinutes: 15, daysAhead: 14, publicEnabled: true, hours: Array.from({ length: 7 }, () => ({ open: at(6), close: at(26), closed: false })) });
    const { body: setup } = await owner.get<Setup>(`${base}/booking/setup`);
    const find = (name: string) => setup.resources.find((resource) => resource.name === name)!.id;
    return { id: created.body.id, slug, base, owner, full: find("Full"), halfA: find("Half A"), halfB: find("Half B") };
  };

  const book = (who: Client, base: string, resourceId: string, start: number, end: number, extra: object = {}) =>
    who.post<BookingDetail & { code?: string }>(`${base}/booking/bookings`, { id: crypto.randomUUID(), resourceId, date: inDays(2), start, end, name: "Test Player", phone: "9812345678", ...extra });

  return { stop: () => proxy.dispose(), db, env, api, adminApi, client, login, admin, makeShop, book };
}
export type World = Awaited<ReturnType<typeof startWorld>>;
