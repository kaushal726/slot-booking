import { Hono } from "hono";
import { z } from "zod";
import { needsSetUp, subscriptionStatus } from "../shared/access.ts";
import { normalisePhone, toSlug } from "../shared/format.ts";
import { localDate } from "../shared/time.ts";
import type { Account, Customer, Member } from "../shared/types.ts";
import { auditStatement, recentAudit } from "./audit.ts";
import { toCsv, type CsvRow } from "./csv.ts";
import type { AppEnv } from "./env.ts";
import { allow } from "./guards.ts";
import { badInput, gmailTaken, notFound, readBody, readQuery } from "./http.ts";
import { newId } from "./ids.ts";
import type { ServerModule } from "./module.ts";
import type { TenantDb } from "./tenantDb.ts";

const MAX_MEMBERS = 25;
const CUSTOMER_PAGE = 50;

export const phoneField = z.string().max(20).transform((value, ctx) => {
  const phone = normalisePhone(value);
  if (!phone) ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit mobile number." });
  return phone ?? "";
});

const coreExports: Record<string, (tenant: TenantDb, timezone: string) => Promise<CsvRow[]>> = {
  customers: (tenant) => tenant.all<CsvRow>("SELECT name AS Name, phone AS Phone FROM customers WHERE shop_id = ?1 ORDER BY name"),
  payments: (tenant) => tenant.all<CsvRow>(
    `SELECT p.local_date AS Date, p.kind AS Type, p.method AS Method, p.effect_paise / 100.0 AS Amount, p.source_id AS Booking, u.name AS "Recorded by"
     FROM payments p JOIN users u ON u.id = p.created_by WHERE p.shop_id = ?1 ORDER BY p.created_at`),
};

/** Reachable after the plan ends, so an owner can still see the plan, renew it and take their data. */
export function accountRoutes(modules: ServerModule[]) {
  const exporters = Object.assign({}, coreExports, ...modules.map((module) => module.exports ?? {})) as typeof coreExports;
  return new Hono<AppEnv>()
    .get("/", allow("shop.view"), async (c) => {
      const { role } = c.get("shop");
      const row = await c.get("tenant").first<Account["shop"] & { planName: string; pricePaise: number; paidUntil: number; suspendedAt: number | null }>(
        `SELECT s.id, s.name, s.slug, s.phone, s.address, s.about, s.timezone, p.name AS planName, p.price_paise AS pricePaise, sub.paid_until AS paidUntil, sub.suspended_at AS suspendedAt
         FROM shops s JOIN subscriptions sub ON sub.shop_id = s.id JOIN plans p ON p.id = sub.plan_id WHERE sub.shop_id = ?1`);
      if (!row) throw notFound();
      const { planName, pricePaise, paidUntil, suspendedAt, ...shop } = row;
      return c.json<Account>({ shop, role, plan: { name: planName, pricePaise }, status: subscriptionStatus(paidUntil, suspendedAt, Date.now()), paidUntil });
    })
    .get("/export/:what", allow("data.export"), async (c) => {
      const what = c.req.param("what");
      const exporter = Object.hasOwn(exporters, what) ? exporters[what] : undefined;
      if (!exporter) throw notFound();
      const { timezone } = c.get("shop");
      const rows = await exporter(c.get("tenant"), timezone);
      await auditStatement(c.get("tenant"), c.get("user").id, "Exported data", what).run();
      return c.body(`\uFEFF${toCsv(rows)}`, 200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${what}-${localDate(Date.now(), timezone)}.csv"`,
      });
    });
}

const profileSchema = z.strictObject({
  name: z.string().trim().min(2).max(60),
  phone: phoneField,
  address: z.string().trim().max(200),
  about: z.string().trim().max(300),
});

/** Gives a new venue its readable link. Once shared it never changes, so this runs only at first set-up. */
async function claimSlug(tenant: TenantDb, name: string): Promise<void> {
  const base = toSlug(name) || "venue";
  for (const slug of [base, `${base}-${newId().slice(0, 4)}`, `${base}-${newId().slice(0, 8)}`]) {
    try {
      await tenant.sql("UPDATE shops SET slug = ?2 WHERE phone = '' AND id = (SELECT shop_id FROM subscriptions WHERE shop_id = ?1)", slug).run();
      return;
    } catch (error) {
      if (!String(error).includes("UNIQUE constraint failed")) throw error;
    }
  }
  throw new Error("No free link name");
}

export const shopRoutes = new Hono<AppEnv>()
  .put("/profile", allow("setup.manage"), async (c) => {
    const input = await readBody(c, profileSchema);
    const tenant = c.get("tenant");
    if (needsSetUp(c.get("shop"))) await claimSlug(tenant, input.name);
    await tenant.batch([
      // `shop_id` here is the subscription's: shops itself is keyed by id.
      tenant.sql("UPDATE shops SET name = ?2, phone = ?3, address = ?4, about = ?5 WHERE id = (SELECT shop_id FROM subscriptions WHERE shop_id = ?1)", input.name, input.phone, input.address, input.about),
      auditStatement(tenant, c.get("user").id, "Changed venue details"),
    ]);
    return c.json({ ok: true });
  })
  .get("/members", allow("members.manage"), async (c) => {
    const rows = await c.get("tenant").all<Omit<Member, "joined"> & { joined: number }>(
      "SELECT m.id, m.email, u.name, m.role, m.user_id IS NOT NULL AS joined FROM shop_members m LEFT JOIN users u ON u.id = m.user_id WHERE m.shop_id = ?1 ORDER BY m.role, m.created_at");
    return c.json<Member[]>(rows.map((row) => ({ ...row, joined: row.joined === 1 })));
  })
  .post("/members", allow("members.manage"), async (c) => {
    const { email } = await readBody(c, z.strictObject({ email: z.string().trim().toLowerCase().pipe(z.email().max(120)) }));
    const tenant = c.get("tenant");
    const count = await tenant.first<{ total: number }>("SELECT COUNT(*) AS total FROM shop_members WHERE shop_id = ?1");
    if ((count?.total ?? 0) >= MAX_MEMBERS) throw badInput("The team is full. Remove someone first.");
    // Links straight away if this person has signed in before.
    try {
      await tenant.sql(
        "INSERT INTO shop_members (shop_id, id, email, user_id, role, created_at) VALUES (?1, ?2, ?3, (SELECT id FROM users WHERE email = ?3 ORDER BY last_login_at DESC LIMIT 1), 'staff', ?4)",
        newId(), email, Date.now()).run();
    } catch (error) {
      throw gmailTaken(error);
    }
    await auditStatement(tenant, c.get("user").id, "Added staff", email).run();
    return c.json({ ok: true }, 201);
  })
  .delete("/members/:memberId", allow("members.manage"), async (c) => {
    const tenant = c.get("tenant");
    const removed = await tenant.first<{ email: string }>("DELETE FROM shop_members WHERE shop_id = ?1 AND id = ?2 AND role = 'staff' RETURNING email", c.req.param("memberId"));
    if (!removed) throw notFound();
    await auditStatement(tenant, c.get("user").id, "Removed staff", removed.email).run();
    return c.json({ ok: true });
  })
  .get("/customers", allow("customers.view"), async (c) => {
    const { q } = readQuery(c, z.object({ q: z.string().trim().max(60).default("") }));
    // instr() rather than LIKE, so % and _ typed by a user are plain characters.
    return c.json(await c.get("tenant").all<Customer>(
      `SELECT id, name, phone FROM customers WHERE shop_id = ?1 AND (?2 = '' OR instr(lower(name), lower(?2)) > 0 OR (?3 <> '' AND instr(phone, ?3) > 0))
       ORDER BY created_at DESC LIMIT ?4`, q, q.replace(/\D/g, ""), CUSTOMER_PAGE));
  })
  .get("/audit", allow("audit.view"), async (c) => c.json(await recentAudit(c.get("tenant"))));
