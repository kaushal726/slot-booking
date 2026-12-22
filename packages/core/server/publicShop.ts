import { isUsable, subscriptionStatus } from "../shared/access.ts";
import { ApiError } from "./http.ts";
import { TenantDb } from "./tenantDb.ts";

export interface PublicShop { id: string; name: string; slug: string; phone: string; address: string; about: string; timezone: string }

/** Finds a shop for a visitor. A missing shop and an unpaid shop give the same answer. */
export async function openShopBySlug(db: D1Database, product: string, module: string, slug: string): Promise<{ shop: PublicShop; tenant: TenantDb }> {
  const row = await db.prepare(
    `SELECT s.id, s.name, s.slug, s.phone, s.address, s.about, s.timezone, sub.paid_until AS paidUntil, sub.suspended_at AS suspendedAt, p.modules
     FROM shops s JOIN subscriptions sub ON sub.shop_id = s.id JOIN plans p ON p.id = sub.plan_id WHERE s.product = ?1 AND s.slug = ?2`,
  ).bind(product, slug).first<PublicShop & { paidUntil: number; suspendedAt: number | null; modules: string }>();
  if (!row || !isUsable(subscriptionStatus(row.paidUntil, row.suspendedAt, Date.now())) || !(JSON.parse(row.modules) as string[]).includes(module)) {
    throw new ApiError(404, "This page isn't available right now.", "unavailable");
  }
  const { paidUntil: _paidUntil, suspendedAt: _suspendedAt, modules: _modules, ...shop } = row;
  return { shop, tenant: new TenantDb(db, shop.id) };
}
