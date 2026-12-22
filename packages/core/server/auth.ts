/* Google sign-in without Firebase. The browser gets an ID token from Google, we verify its signature,
 * then use our own session: a random cookie whose hash is stored in D1. */
import type { Context } from "hono";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import type { AuthConfig } from "../shared/types.ts";
import type { AppEnv, Env, SessionUser } from "./env.ts";
import { ApiError, MESSAGES, notFound, readBody } from "./http.ts";
import { newId, randomToken, sha256Hex } from "./ids.ts";
import { clearExpired, limitByIp } from "./rateLimit.ts";
import { DAY_MS } from "../shared/time.ts";

const GOOGLE_KEYS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const SESSION_DAYS = 30;
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
const SIGN_IN_LIMIT = { action: "sign-in", max: 20, windowMs: 10 * 60_000 };

interface Identity { sub: string; email: string; name: string }

async function verifyGoogleToken(token: string, clientId: string): Promise<Identity> {
  try {
    const { payload } = await jwtVerify(token, GOOGLE_KEYS, { issuer: GOOGLE_ISSUERS, audience: clientId, algorithms: ["RS256"] });
    if (!payload.sub || typeof payload.email !== "string" || payload.email_verified !== true) throw new Error("Unverified account");
    const email = payload.email.toLowerCase();
    return { sub: payload.sub, email, name: typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : email };
  } catch {
    throw new ApiError(401, MESSAGES.signIn, "sign_in");
  }
}

const isHttps = (c: Context<AppEnv>) => new URL(c.req.url).protocol === "https:";
/** `__Host-` makes browsers refuse the cookie unless it is Secure and set by this exact host. */
const cookieName = (c: Context<AppEnv>) => (isHttps(c) ? "__Host-session" : "session");
const cookieOptions = (c: Context<AppEnv>) => ({ httpOnly: true, sameSite: "Lax" as const, path: "/", secure: isHttps(c) });

const devLoginAllowed = (c: Context<AppEnv>) => c.env.DEV_AUTH === "1" && LOCAL_HOSTS.includes(new URL(c.req.url).hostname);

async function signIn(c: Context<AppEnv>, identity: Identity): Promise<void> {
  const db = c.env.DB;
  const now = Date.now();
  const user = await db.prepare(
    `INSERT INTO users (id, google_sub, email, name, created_at, last_login_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
     ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, last_login_at = excluded.last_login_at RETURNING id`,
  ).bind(newId(), identity.sub, identity.email, identity.name, now).first<{ id: string }>();
  if (!user) throw new Error("User upsert returned nothing");
  const token = randomToken();
  const expiresAt = now + SESSION_DAYS * DAY_MS;
  await db.batch([
    // Invites are by email: the first sign-in with that verified email accepts them.
    db.prepare("UPDATE shop_members SET user_id = ?1 WHERE email = ?2 AND user_id IS NULL").bind(user.id, identity.email),
    db.prepare("INSERT INTO sessions (id_hash, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)").bind(await sha256Hex(token), user.id, now, expiresAt),
  ]);
  setCookie(c, cookieName(c), token, { ...cookieOptions(c), expires: new Date(expiresAt) });
  await clearExpired(db, now);
}

export async function readSession(c: Context<AppEnv>): Promise<SessionUser | null> {
  const token = getCookie(c, cookieName(c));
  if (!token) return null;
  return c.env.DB.prepare("SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?1 AND s.expires_at > ?2")
    .bind(await sha256Hex(token), Date.now()).first<SessionUser>();
}

export function isPlatformAdmin(env: Env, email: string): boolean {
  return (env.PLATFORM_ADMIN_EMAILS ?? "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean).includes(email);
}

export const authRoutes = new Hono<AppEnv>()
  .get("/config", (c) =>
    c.json<AuthConfig>({ googleClientId: c.env.GOOGLE_CLIENT_ID ?? "", turnstileSiteKey: c.env.TURNSTILE_SITE_KEY ?? "", devLogin: devLoginAllowed(c) }))
  .post("/google", async (c) => {
    await limitByIp(c, SIGN_IN_LIMIT);
    const { credential } = await readBody(c, z.strictObject({ credential: z.string().min(20).max(5000) }));
    if (!c.env.GOOGLE_CLIENT_ID) throw new ApiError(503, "Sign-in isn't set up yet.", "not_configured");
    await signIn(c, await verifyGoogleToken(credential, c.env.GOOGLE_CLIENT_ID));
    return c.json({ ok: true });
  })
  .post("/dev", async (c) => {
    if (!devLoginAllowed(c)) throw notFound();
    const { email } = await readBody(c, z.strictObject({ email: z.email().endsWith(".test").max(100) }));
    await signIn(c, { sub: `dev:${email}`, email, name: email.split("@")[0] ?? email });
    return c.json({ ok: true });
  })
  .post("/logout", async (c) => {
    const token = getCookie(c, cookieName(c));
    if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE id_hash = ?1").bind(await sha256Hex(token)).run();
    deleteCookie(c, cookieName(c), cookieOptions(c));
    return c.json({ ok: true });
  });
