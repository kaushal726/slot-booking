/* What a visitor can reach without signing in. It says only whether a slot is free, never who booked it. */
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../../packages/core/server/env.ts";
import { ApiError, badInput, notFound, readBody, readQuery } from "../../../packages/core/server/http.ts";
import { newId, randomToken, sha256Hex } from "../../../packages/core/server/ids.ts";
import { listOpenShops, openShopBySlug } from "../../../packages/core/server/publicShop.ts";
import { limitByIp, limitPublicReads } from "../../../packages/core/server/rateLimit.ts";
import { phoneField } from "../../../packages/core/server/shopRoutes.ts";
import { verifyHuman } from "../../../packages/core/server/turnstile.ts";
import { addDays, DAY_MINUTES, isIsoDate, localDate, MINUTE_MS, toBusinessMinute, toUtcMs, weekdayOf } from "../../../packages/core/shared/time.ts";
import { isWithinHours, quote, slotStarts } from "../shared/rules.ts";
import type { PublicDay, PublicRequest, PublicVenue, Setup } from "../shared/types.ts";
import { busyUnits, insertBookings, isFree, resolveSlot } from "./bookings.ts";
import { loadSetup } from "./setup.ts";

const REQUEST_LIMIT = { action: "slot-request", max: 6, windowMs: 10 * MINUTE_MS };
const MAX_HOLDS_PER_PHONE = 2;
const MAX_PUBLIC_MINUTES = 4 * 60;

const requestSchema = z.strictObject({
  resourceId: z.uuid(), date: z.string().refine(isIsoDate), start: z.int().min(0).max(DAY_MINUTES * 2), end: z.int().min(0).max(DAY_MINUTES * 2),
  name: z.string().trim().min(2).max(60), phone: phoneField, turnstileToken: z.string().max(4000).optional(),
});

const isAccepting = (setup: Setup) => setup.publicEnabled && setup.resources.some((resource) => resource.active);

function assertPublicDate(date: string, setup: Setup, timezone: string): void {
  const today = localDate(Date.now(), timezone);
  // Yesterday is allowed because its late-night slots may still be ahead of us at 1 AM.
  if (date < addDays(today, -1) || date > addDays(today, setup.daysAhead)) throw badInput("This date isn't open for booking.");
}

export const publicBookingRoutes = (product: string) => {
  const open = (db: D1Database, slug: string) => openShopBySlug(db, product, "booking", slug);
  const routes = new Hono<AppEnv>();
  routes.use("*", async (c, next) => {
    limitPublicReads(c);
    await next();
  });
  return routes
    .get("/venues", async (c) => c.json(await listOpenShops(c.env.DB, product, "booking")))
    .get("/venues/:slug", async (c) => {
      const { shop, tenant } = await open(c.env.DB, c.req.param("slug"));
      const setup = await loadSetup(tenant);
      return c.json<PublicVenue>({
        name: shop.name, phone: shop.phone, address: shop.address, about: shop.about, timezone: shop.timezone, today: localDate(Date.now(), shop.timezone),
        daysAhead: setup.daysAhead, slotMinutes: setup.slotMinutes, accepting: isAccepting(setup),
        resources: setup.resources.filter((resource) => resource.active).map(({ id, name }) => ({ id, name })),
      });
    })
    .get("/venues/:slug/slots", async (c) => {
      const { date } = readQuery(c, z.object({ date: z.string().refine(isIsoDate) }));
      const { shop, tenant } = await open(c.env.DB, c.req.param("slug"));
      const setup = await loadSetup(tenant);
      if (!isAccepting(setup)) return c.json<PublicDay>({ date, resources: [] });
      assertPublicDate(date, setup, shop.timezone);
      const now = Date.now();
      // Times already gone are left out, so a visitor never reads them as "booked".
      const starts = slotStarts(setup.hours[weekdayOf(date)], setup.slotMinutes).filter((start) => toUtcMs(date, start, shop.timezone) > now);
      const busy = await busyUnits(tenant, toUtcMs(date, 0, shop.timezone), toUtcMs(date, DAY_MINUTES * 2, shop.timezone), now);
      return c.json<PublicDay>({
        date,
        resources: setup.resources.filter((resource) => resource.active).map((resource) => ({
          id: resource.id,
          slots: starts.map((start) => {
            const end = start + setup.slotMinutes;
            const startAt = toUtcMs(date, start, shop.timezone);
            return {
              start,
              free: isFree(busy, resource.spaceIds, startAt, startAt + setup.slotMinutes * MINUTE_MS),
              pricePaise: quote({ date, start, end, resourceId: resource.id, ratePaise: resource.ratePaise, rules: setup.priceRules }).totalPaise,
            };
          }),
        })),
      });
    })
    .post("/venues/:slug/requests", async (c) => {
      const { shop, tenant } = await open(c.env.DB, c.req.param("slug"));
      // Counted per venue, because many phones on one mobile network can share an address.
      await limitByIp(c, { ...REQUEST_LIMIT, action: `${REQUEST_LIMIT.action}:${shop.id}` });
      const input = await readBody(c, requestSchema);
      await verifyHuman(c.env, input.turnstileToken);
      const setup = await loadSetup(tenant);
      if (!isAccepting(setup)) throw badInput("Online requests are off right now. Please message the venue.");
      assertPublicDate(input.date, setup, shop.timezone);
      const dayOpen = setup.hours[weekdayOf(input.date)]?.open ?? 0;
      const onGrid = (input.start - dayOpen) % setup.slotMinutes === 0 && (input.end - input.start) % setup.slotMinutes === 0;
      if (!onGrid || input.end - input.start > Math.max(MAX_PUBLIC_MINUTES, setup.slotMinutes) || !isWithinHours(setup.hours, input.date, input.start, input.end)) throw badInput();
      const slot = resolveSlot(setup, input, shop.timezone);
      const now = Date.now();
      if (slot.startAt <= now) throw badInput("This time has already passed.");
      const holds = await tenant.first<{ total: number }>(
        "SELECT COUNT(*) AS total FROM bk_bookings WHERE shop_id = ?1 AND status = 'held' AND contact_phone = ?2 AND hold_expires_at > ?3", input.phone, now);
      if ((holds?.total ?? 0) >= MAX_HOLDS_PER_PHONE) throw new ApiError(429, "You already have requests waiting. Please message the venue to confirm them.", "too_many_holds");
      const token = randomToken();
      const holdExpiresAt = Math.min(now + setup.holdMinutes * MINUTE_MS, slot.startAt);
      await insertBookings(tenant, [{
        id: newId(), slot, kind: "booking", status: "held", source: "public", name: input.name, phone: input.phone, note: "", pricePaise: slot.quote.totalPaise,
        seriesId: null, holdExpiresAt, tokenHash: await sha256Hex(token), userId: null,
      }], now);
      return c.json({ token, holdExpiresAt, pricePaise: slot.quote.totalPaise }, 201);
    })
    .get("/requests/:token", async (c) => {
      const tokenHash = await sha256Hex(c.req.param("token"));
      const row = await c.env.DB.prepare(
        "SELECT s.slug, b.id FROM bk_bookings b JOIN shops s ON s.id = b.shop_id WHERE b.public_token_hash = ?1 AND s.product = ?2").bind(tokenHash, product).first<{ slug: string; id: string }>();
      if (!row) throw notFound();
      const { shop, tenant } = await open(c.env.DB, row.slug);
      const booking = await tenant.first<Omit<PublicRequest, "venue" | "start" | "end"> & { startAt: number; endAt: number }>(
        `SELECT r.name AS resourceName, b.contact_name AS name, b.business_date AS date, b.start_at AS startAt, b.end_at AS endAt, b.price_paise AS pricePaise, b.status, b.hold_expires_at AS holdExpiresAt
         FROM bk_bookings b JOIN bk_resources r ON r.shop_id = b.shop_id AND r.id = b.resource_id WHERE b.shop_id = ?1 AND b.id = ?2`, row.id);
      if (!booking) throw notFound();
      const { startAt, endAt, ...rest } = booking;
      const start = toBusinessMinute(startAt, booking.date, shop.timezone);
      return c.json<PublicRequest>({
        ...rest, start, end: start + (endAt - startAt) / MINUTE_MS,
        status: booking.status === "held" && (booking.holdExpiresAt ?? 0) <= Date.now() ? "expired" : booking.status,
        venue: { name: shop.name, slug: shop.slug, phone: shop.phone, address: shop.address },
      });
    });
};
