import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { subscriptionStatus } from "../shared/access.ts";
import type { AdminMe, Me, ProductInfo, ShopSummary } from "../shared/types.ts";
import { requireAdmin } from "./adminAccess.ts";
import { adminTeamRoutes } from "./adminTeamRoutes.ts";
import { authRoutes } from "./auth.ts";
import type { AppEnv, Env } from "./env.ts";
import { requireActivePlan, requireModule, requireShop, requireUser } from "./guards.ts";
import { ApiError, forbidden, MESSAGES, notFound } from "./http.ts";
import type { ServerModule } from "./module.ts";
import { platformRoutes } from "./platformRoutes.ts";
import { accountRoutes, shopRoutes } from "./shopRoutes.ts";

const MAX_BODY_BYTES = 32 * 1024;
const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];

export interface ProductConfig {
  /** Shops belong to one product; this app never serves another product's shops. */
  product: string;
  modules: ServerModule[];
}

/** What every API here starts with: CSRF and size checks, safe errors, sign-in. */
function baseApi() {
  const api = new Hono<AppEnv>().basePath("/api");

  api.use("*", async (c, next) => {
    // Another site can't send our Origin, nor JSON without a preflight we never approve. This blocks CSRF.
    if (!SAFE_METHODS.includes(c.req.method)) {
      if (c.req.header("Origin") !== new URL(c.req.url).origin) throw forbidden();
      if (!c.req.header("Content-Type")?.startsWith("application/json")) throw new ApiError(415, MESSAGES.badInput, "bad_input");
    }
    await next();
    c.header("Cache-Control", "no-store");
  });
  api.use("*", bodyLimit({ maxSize: MAX_BODY_BYTES, onError: () => { throw new ApiError(413, MESSAGES.badInput, "bad_input"); } }));

  api.notFound(() => { throw notFound(); });
  api.onError((error, c) => {
    c.header("Cache-Control", "no-store");
    if (error instanceof ApiError) return c.json({ error: error.message, code: error.code, field: error.field }, error.status);
    // Details go to the server log only.
    console.error("Unhandled API error", error);
    return c.json({ error: MESSAGES.server, code: "server" }, 500);
  });
  api.route("/auth", authRoutes);
  return api;
}

/** A product's API. Order matters: everything after `requireUser` is closed unless a check lets it through. */
export function createApi({ product, modules }: ProductConfig) {
  const api = baseApi();

  // Public
  for (const module of modules) if (module.publicRoutes) api.route(`/public/${module.name}`, module.publicRoutes(product));

  // Signed in
  api.use("*", requireUser);
  api.get("/me", async (c) => {
    const user = c.get("user");
    const { results } = await c.env.DB.prepare(
      `SELECT s.id, s.name, s.slug, m.role, sub.paid_until AS paidUntil, sub.suspended_at AS suspendedAt FROM shop_members m
       JOIN shops s ON s.id = m.shop_id JOIN subscriptions sub ON sub.shop_id = s.id WHERE m.user_id = ?1 AND s.product = ?2 ORDER BY s.name`,
    ).bind(user.id, product).all<Omit<ShopSummary, "status"> & { paidUntil: number; suspendedAt: number | null }>();
    const shops = results.map(({ paidUntil, suspendedAt, ...shop }) => ({ ...shop, status: subscriptionStatus(paidUntil, suspendedAt, Date.now()) }));
    return c.json<Me>({ user: { name: user.name, email: user.email }, shops });
  });

  // Member of the shop
  api.use("/shops/:shopId/*", requireShop(product));
  api.route("/shops/:shopId/account", accountRoutes(modules));

  // Paid
  api.use("/shops/:shopId/*", requireActivePlan);
  api.route("/shops/:shopId", shopRoutes);
  for (const module of modules) {
    api.use(`/shops/:shopId/${module.name}/*`, requireModule(module.name));
    api.route(`/shops/:shopId/${module.name}`, module.routes);
  }
  return api;
}

export interface AdminConfig {
  products: ProductInfo[];
  /** Used to set up a new venue in any of the products. */
  modules: ServerModule[];
}

/** The admin site's API. It runs apart from the products, so their public sites have no admin routes at all. */
export function createAdminApi({ products, modules }: AdminConfig) {
  const api = baseApi();
  api.use("*", requireUser);
  api.use("*", requireAdmin);
  api.get("/me", (c) => {
    const { name, email } = c.get("user");
    return c.json<AdminMe>({ user: { name, email }, role: c.get("adminRole") });
  });
  api.route("/platform/team", adminTeamRoutes);
  api.route("/platform", platformRoutes(products, modules));
  return api;
}

const GOOGLE = "https://accounts.google.com/gsi/";
const TURNSTILE = "https://challenges.cloudflare.com";

export const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": [
    "default-src 'self'",
    `script-src 'self' ${GOOGLE}client ${TURNSTILE}`,
    `style-src 'self' 'unsafe-inline' ${GOOGLE}style`,
    "img-src 'self' data:",
    `connect-src 'self' ${GOOGLE}`,
    `frame-src ${GOOGLE} ${TURNSTILE}`,
    "frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'", "form-action 'self'",
  ].join("; "),
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  // Google's sign-in popup has to be able to report back.
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

export function createWorker(api: ReturnType<typeof baseApi>): ExportedHandler<Env> {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (env.PUBLIC_URL && url.origin !== env.PUBLIC_URL) return Response.redirect(`${env.PUBLIC_URL}${url.pathname}${url.search}`, 301);
      const response = url.pathname.startsWith("/api/") ? await api.fetch(request, env, ctx) : await env.ASSETS.fetch(request);
      const secured = new Response(response.body, response);
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) secured.headers.set(name, value);
      secured.headers.delete("Access-Control-Allow-Origin");
      return secured;
    },
  };
}
