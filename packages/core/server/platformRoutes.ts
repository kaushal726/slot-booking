/* For the people who run the SaaS, across every product: create shops, record subscription payments, suspend. It never shows a shop's bookings or money. */
import { Hono } from "hono";
import { z } from "zod";
import { subscriptionStatus } from "../shared/access.ts";
import { addMonths, DAY_MS } from "../shared/time.ts";
import type { PlatformShop, ProductInfo } from "../shared/types.ts";
import { allowAdmin } from "./adminAccess.ts";
import { audit, auditStatement } from "./audit.ts";
import type { AppEnv } from "./env.ts";
import { ApiError, gmailTaken, MESSAGES, notFound, readBody, stale } from "./http.ts";
import { newId } from "./ids.ts";
import type { ServerModule } from "./module.ts";
import { TenantDb } from "./tenantDb.ts";

const DEFAULT_PLAN = "standard";
const MAX_SHOPS_LISTED = 500;

const createSchema = z.strictObject({
  product: z.string().max(40),
  ownerEmail: z.string().trim().toLowerCase().pipe(z.email().max(120)),
  /** A free trial, or months already paid for. */
  plan: z.union([z.strictObject({ trialDays: z.int().min(1).max(90) }), z.strictObject({ months: z.int().min(1).max(24), amountPaise: z.int().min(0).max(100_000_000) })]),
});
const paymentSchema = z.strictObject({ id: z.uuid(), months: z.int().min(1).max(24), amountPaise: z.int().min(0).max(100_000_000), note: z.string().trim().max(200).default("") });

export function platformRoutes(products: ProductInfo[], modules: ServerModule[]) {
  const findShop = async (db: D1Database, id: string) => {
    const shop = await db.prepare("SELECT s.id, sub.paid_until AS paidUntil FROM shops s JOIN subscriptions sub ON sub.shop_id = s.id WHERE s.id = ?1")
      .bind(id).first<{ id: string; paidUntil: number }>();
    if (!shop) throw notFound();
    return { ...shop, tenant: new TenantDb(db, shop.id) };
  };

  return new Hono<AppEnv>()
    .get("/products", allowAdmin("venues.view"), (c) => c.json<ProductInfo[]>(products))
    .get("/shops", allowAdmin("venues.view"), async (c) => {
      const { results } = await c.env.DB.prepare(
        `SELECT s.id, s.product, s.name, s.slug, s.phone, s.created_at AS createdAt, sub.paid_until AS paidUntil, sub.suspended_at AS suspendedAt,
           (SELECT email FROM shop_members m WHERE m.shop_id = s.id AND m.role = 'owner' LIMIT 1) AS ownerEmail
         FROM shops s JOIN subscriptions sub ON sub.shop_id = s.id ORDER BY sub.paid_until LIMIT ?1`,
      ).bind(MAX_SHOPS_LISTED).all<Omit<PlatformShop, "status"> & { suspendedAt: number | null }>();
      const now = Date.now();
      return c.json<PlatformShop[]>(results.map(({ suspendedAt, ...shop }) => ({ ...shop, status: subscriptionStatus(shop.paidUntil, suspendedAt, now) })));
    })
    .post("/shops", allowAdmin("venues.create"), async (c) => {
      const input = await readBody(c, createSchema);
      if (!products.some((product) => product.id === input.product)) throw new ApiError(400, MESSAGES.badInput, "bad_input", "product");
      const db = c.env.DB;
      const now = Date.now();
      const id = newId();
      const tenant = new TenantDb(db, id);
      const { plan } = input;
      const paidUntil = "months" in plan ? addMonths(now, plan.months) : now + plan.trialDays * DAY_MS;
      try {
        await db.batch([
          // The owner fills in the name and phone at first sign-in. Until then the id holds the link's place.
          db.prepare("INSERT INTO shops (id, product, slug, name, phone, created_at) VALUES (?1, ?2, ?1, '', '', ?3)").bind(id, input.product, now),
          tenant.sql("INSERT INTO subscriptions (shop_id, plan_id, paid_until) VALUES (?1, ?2, ?3)", DEFAULT_PLAN, paidUntil),
          ...("months" in plan ? [tenant.sql("INSERT INTO subscription_payments (shop_id, id, amount_paise, months, paid_until, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            newId(), plan.amountPaise, plan.months, paidUntil, c.get("user").id, now)] : []),
          tenant.sql("INSERT INTO shop_members (shop_id, id, email, user_id, role, created_at) VALUES (?1, ?2, ?3, (SELECT id FROM users WHERE email = ?3 ORDER BY last_login_at DESC LIMIT 1), 'owner', ?4)", newId(), input.ownerEmail, now),
          ...modules.flatMap((module) => module.setUpShop?.(tenant) ?? []),
          auditStatement(tenant, c.get("user").id, "Created venue"),
        ]);
      } catch (error) {
        throw gmailTaken(error);
      }
      return c.json({ id }, 201);
    })
    .post("/shops/:id/payments", allowAdmin("plans.record"), async (c) => {
      const input = await readBody(c, paymentSchema);
      const { tenant, paidUntil } = await findShop(c.env.DB, c.req.param("id"));
      const existing = () => tenant.first("SELECT id FROM subscription_payments WHERE shop_id = ?1 AND id = ?2", input.id);
      if (await existing()) return c.json({ ok: true });
      const now = Date.now();
      const next = addMonths(Math.max(now, paidUntil), input.months);
      // The insert only happens while paid_until is what we read, so two payments at once can't both extend from the same date.
      const [inserted] = await tenant.batch([
        tenant.sql(
          `INSERT INTO subscription_payments (shop_id, id, amount_paise, months, note, paid_until, created_by, created_at)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE EXISTS (SELECT 1 FROM subscriptions WHERE shop_id = ?1 AND paid_until = ?9) ON CONFLICT (id) DO NOTHING`,
          input.id, input.amountPaise, input.months, input.note, next, c.get("user").id, now, paidUntil),
        tenant.sql(
          "UPDATE subscriptions SET paid_until = ?2 WHERE shop_id = ?1 AND paid_until = ?3 AND EXISTS (SELECT 1 FROM subscription_payments WHERE shop_id = ?1 AND id = ?4 AND paid_until = ?2)",
          next, paidUntil, input.id),
      ]);
      if (!inserted?.meta.changes) {
        if (await existing()) return c.json({ ok: true });
        throw stale();
      }
      await audit(tenant, c.get("user").id, "Recorded plan payment", `${input.months} month(s)`);
      return c.json({ ok: true });
    })
    .post("/shops/:id/suspend", allowAdmin("venues.pause"), async (c) => {
      const { suspended } = await readBody(c, z.strictObject({ suspended: z.boolean() }));
      const { tenant } = await findShop(c.env.DB, c.req.param("id"));
      await tenant.batch([
        tenant.sql("UPDATE subscriptions SET suspended_at = ?2 WHERE shop_id = ?1", suspended ? Date.now() : null),
        auditStatement(tenant, c.get("user").id, suspended ? "Suspended venue" : "Resumed venue"),
      ]);
      return c.json({ ok: true });
    });
}
