import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { can, isUsable, subscriptionStatus, type Permission, type Role } from "../shared/access.ts";
import { isPlatformAdmin, readSession } from "./auth.ts";
import type { AppEnv } from "./env.ts";
import { ApiError, forbidden, MESSAGES } from "./http.ts";
import { TenantDb } from "./tenantDb.ts";

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const user = await readSession(c);
  if (!user) throw new ApiError(401, MESSAGES.signIn, "sign_in");
  c.set("user", user);
  await next();
});

export const requirePlatformAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (!isPlatformAdmin(c.env, c.get("user").email)) throw forbidden();
  await next();
});

/** Membership is read from the database every time, so removing someone locks them out at once. */
export const requireShop = (product: string) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const row = await c.env.DB.prepare(
      `SELECT s.id, s.name, s.slug, s.phone, s.timezone, m.role, sub.paid_until AS paidUntil, sub.suspended_at AS suspendedAt, p.modules
       FROM shop_members m JOIN shops s ON s.id = m.shop_id JOIN subscriptions sub ON sub.shop_id = s.id JOIN plans p ON p.id = sub.plan_id
       WHERE m.shop_id = ?1 AND m.user_id = ?2 AND s.product = ?3`,
    ).bind(c.req.param("shopId"), c.get("user").id, product)
      .first<{ id: string; name: string; slug: string; phone: string; timezone: string; role: Role; paidUntil: number; suspendedAt: number | null; modules: string }>();
    // The same answer whether the shop does not exist or belongs to someone else.
    if (!row) throw forbidden();
    c.set("shop", { ...row, modules: JSON.parse(row.modules) as string[] });
    c.set("tenant", new TenantDb(c.env.DB, row.id));
    await next();
  });

export const requireActivePlan = createMiddleware<AppEnv>(async (c, next) => {
  const shop = c.get("shop");
  if (!isUsable(subscriptionStatus(shop.paidUntil, shop.suspendedAt, Date.now()))) throw new ApiError(402, MESSAGES.planEnded, "plan_ended");
  await next();
});

export const requireModule = (name: string) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!c.get("shop").modules.includes(name)) throw forbidden();
    await next();
  });

export const allow = (permission: Permission) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!can(c.get("shop").role, permission)) throw forbidden();
    await next();
  });

export function assertAllowed(c: Context<AppEnv>, permission: Permission): void {
  if (!can(c.get("shop").role, permission)) throw forbidden();
}
