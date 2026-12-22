import { Hono, type Context } from "hono";
import { z } from "zod";
import { audit, auditStatement } from "../../../packages/core/server/audit.ts";
import type { AppEnv } from "../../../packages/core/server/env.ts";
import { allow, assertAllowed } from "../../../packages/core/server/guards.ts";
import { badInput, notFound, readBody, readQuery } from "../../../packages/core/server/http.ts";
import { newId } from "../../../packages/core/server/ids.ts";
import { paymentsFor, recordPayment, reversePayment } from "../../../packages/core/server/payments.ts";
import { phoneField } from "../../../packages/core/server/shopRoutes.ts";
import { addDays, DAY_MINUTES, DAY_MS, isIsoDate, localDate, toUtcMs, weekdayOf } from "../../../packages/core/shared/time.ts";
import { chargePaise, duePaise, UNIT_MINUTES, type PriceLine } from "../shared/rules.ts";
import type { BookingDetail, CustomerDetail, DayView, SeriesPreview } from "../shared/types.ts";
import {
  BOOKING_COLUMNS, BOOKING_FROM, busyUnits, cancelSeries, closeBooking, confirmBooking, getBooking, insertBookings, isFree, moveBooking, resolveSlot,
  type BookingRow, type NewBooking, type ResolvedSlot,
} from "./bookings.ts";
import { buildReport } from "./reports.ts";
import { addResourceStatements, loadSetup } from "./setup.ts";
import { toBooking } from "./view.ts";

const SOURCE = "booking";
const MAX_DAYS_AHEAD = 180;
const MAX_SERIES_WEEKS = 12;
const MAX_RESOURCES = 40;
const MAX_REPORT_DAYS = 92;
const MAX_LISTED = 100;
const MAX_PRICE_PAISE = 10_000_000;

const dateField = z.string().refine(isIsoDate);
const minuteField = z.int().min(0).max(DAY_MINUTES * 2);
const paiseField = z.int().min(0).max(MAX_PRICE_PAISE);
const nameField = z.string().trim().min(2).max(60);
const noteField = z.string().trim().max(300).default("");
const versionField = z.int().min(1);
const methodField = z.enum(["cash", "upi", "card"]);
const slotFields = { resourceId: z.uuid(), date: dateField, start: minuteField, end: minuteField };

const createSchema = z.strictObject({ id: z.uuid(), ...slotFields, name: nameField, phone: phoneField, note: noteField, pricePaise: paiseField.optional() });
const blockSchema = z.strictObject({ id: z.uuid(), ...slotFields, note: noteField });
const seriesFields = { ...slotFields, weekdays: z.array(z.int().min(0).max(6)).min(1).max(7), weeks: z.int().min(1).max(MAX_SERIES_WEEKS) };
const seriesSchema = z.strictObject({ ...seriesFields, id: z.uuid(), name: nameField, phone: phoneField, note: noteField, skipDates: z.array(dateField).max(100) });

const settingsSchema = z.strictObject({
  slotMinutes: z.literal([30, 60, 90, 120]),
  holdMinutes: z.int().min(5).max(240),
  daysAhead: z.int().min(1).max(60),
  publicEnabled: z.boolean(),
  hours: z.array(z.strictObject({ open: z.int().min(0).max(DAY_MINUTES - UNIT_MINUTES).multipleOf(UNIT_MINUTES), close: z.int().max(DAY_MINUTES * 2).multipleOf(UNIT_MINUTES), closed: z.boolean() })
    .refine((day) => day.closed || (day.close > day.open && day.close - day.open <= DAY_MINUTES), "Closing time must be after opening time.")).length(7),
});
const rulesSchema = z.strictObject({
  rules: z.array(z.strictObject({
    label: z.string().trim().min(1).max(30), resourceId: z.uuid().nullable(), weekdays: z.array(z.int().min(0).max(6)).min(1).max(7),
    start: minuteField.multipleOf(UNIT_MINUTES), end: minuteField.multipleOf(UNIT_MINUTES), ratePaise: paiseField,
  }).refine((rule) => rule.end > rule.start, "The end time must be after the start time.")).max(30),
});
const resourceSchema = z.strictObject({
  name: z.string().trim().min(1).max(40), ratePaise: paiseField,
  halves: z.strictObject({ names: z.tuple([z.string().trim().min(1).max(40), z.string().trim().min(1).max(40)]), ratePaise: paiseField }).nullable(),
});

type Ctx = Context<AppEnv>;
const userId = (c: Ctx) => c.get("user").id;

/** Staff can book from yesterday (late entries) up to six months ahead. */
function assertBookableDate(date: string, timezone: string): void {
  const today = localDate(Date.now(), timezone);
  if (date < addDays(today, -1) || date > addDays(today, MAX_DAYS_AHEAD)) throw badInput("Pick a date within the next 6 months.");
}

async function detail(c: Ctx, id: string): Promise<BookingDetail> {
  const tenant = c.get("tenant");
  const [row, payments] = await Promise.all([getBooking(tenant, id), paymentsFor(tenant, { module: SOURCE, id })]);
  return { ...toBooking(row, Date.now()), priceLines: JSON.parse(row.priceLines) as PriceLine[], payments };
}

const newStaffBooking = (c: Ctx, slot: ResolvedSlot, input: Pick<NewBooking, "id" | "name" | "phone" | "note" | "pricePaise">, extra: Partial<NewBooking> = {}): NewBooking => ({
  kind: "booking", status: "confirmed", source: "staff", seriesId: null, holdExpiresAt: null, tokenHash: null, userId: userId(c), ...input, slot, ...extra,
});

/** Saves once even if the phone retries: the id comes from the client. */
async function saveOnce(c: Ctx, booking: NewBooking): Promise<Response> {
  const tenant = c.get("tenant");
  const existing = () => tenant.first("SELECT id FROM bk_bookings WHERE shop_id = ?1 AND id = ?2", booking.id);
  if (!(await existing())) {
    try {
      await insertBookings(tenant, [booking], Date.now());
      await audit(tenant, userId(c), booking.kind === "block" ? "Blocked time" : "Created booking", booking.id);
    } catch (error) {
      if (!(await existing())) throw error;
    }
  }
  return c.json(await detail(c, booking.id), 201);
}

function seriesDates(input: { date: string; weekdays: number[]; weeks: number }): string[] {
  return Array.from({ length: input.weeks * 7 }, (_, index) => addDays(input.date, index)).filter((date) => input.weekdays.includes(weekdayOf(date)));
}

export const bookingRoutes = new Hono<AppEnv>()
  .get("/setup", allow("bookings.view"), async (c) => c.json(await loadSetup(c.get("tenant"))))
  .put("/settings", allow("setup.manage"), async (c) => {
    const input = await readBody(c, settingsSchema);
    const tenant = c.get("tenant");
    await tenant.batch([
      tenant.sql("UPDATE bk_settings SET slot_minutes = ?2, hold_minutes = ?3, days_ahead = ?4, public_enabled = ?5, hours = ?6 WHERE shop_id = ?1",
        input.slotMinutes, input.holdMinutes, input.daysAhead, input.publicEnabled ? 1 : 0, JSON.stringify(input.hours)),
      auditStatement(tenant, userId(c), "Changed timings"),
    ]);
    return c.json({ ok: true });
  })
  .put("/price-rules", allow("setup.manage"), async (c) => {
    const { rules } = await readBody(c, rulesSchema);
    const tenant = c.get("tenant");
    const { resources } = await loadSetup(tenant);
    if (rules.some((rule) => rule.resourceId !== null && !resources.some((resource) => resource.id === rule.resourceId))) throw badInput();
    await tenant.batch([
      tenant.sql("UPDATE bk_settings SET price_rules = ?2 WHERE shop_id = ?1", JSON.stringify(rules)),
      auditStatement(tenant, userId(c), "Changed special prices"),
    ]);
    return c.json({ ok: true });
  })
  .post("/resources", allow("setup.manage"), async (c) => {
    const input = await readBody(c, resourceSchema);
    const tenant = c.get("tenant");
    const count = await tenant.first<{ total: number; last: number }>("SELECT COUNT(*) AS total, COALESCE(MAX(sort), 0) AS last FROM bk_resources WHERE shop_id = ?1");
    if ((count?.total ?? 0) + 3 > MAX_RESOURCES) throw badInput("You've reached the limit.");
    await tenant.batch([...addResourceStatements(tenant, (count?.last ?? 0) + 1, input), auditStatement(tenant, userId(c), "Added to venue", input.name)]);
    return c.json({ ok: true }, 201);
  })
  .patch("/resources/:id", allow("setup.manage"), async (c) => {
    const input = await readBody(c, z.strictObject({ name: z.string().trim().min(1).max(40), ratePaise: paiseField, active: z.boolean() }));
    const tenant = c.get("tenant");
    const result = await tenant.sql("UPDATE bk_resources SET name = ?3, rate_paise = ?4, active = ?5 WHERE shop_id = ?1 AND id = ?2", c.req.param("id"), input.name, input.ratePaise, input.active ? 1 : 0).run();
    if (!result.meta.changes) throw notFound();
    await audit(tenant, userId(c), "Changed venue setup", input.name);
    return c.json({ ok: true });
  })

  .get("/day", allow("bookings.view"), async (c) => {
    const { date } = readQuery(c, z.object({ date: dateField }));
    const { timezone } = c.get("shop");
    const now = Date.now();
    const rows = await c.get("tenant").all<BookingRow>(
      `SELECT ${BOOKING_COLUMNS} ${BOOKING_FROM} WHERE b.shop_id = ?1 AND b.start_at < ?3 AND b.start_at >= ?2 - ?5 AND b.end_at > ?2
         AND (b.status IN ('confirmed', 'no_show') OR (b.status = 'held' AND b.hold_expires_at > ?4)) ORDER BY b.start_at`,
      toUtcMs(date, 0, timezone), toUtcMs(date, DAY_MINUTES * 2, timezone), now, DAY_MS);
    return c.json<DayView>({ date, bookings: rows.map((row) => toBooking(row, now)) });
  })
  .get("/requests", allow("bookings.view"), async (c) => {
    const now = Date.now();
    const rows = await c.get("tenant").all<BookingRow>(
      `SELECT ${BOOKING_COLUMNS} ${BOOKING_FROM} WHERE b.shop_id = ?1 AND b.source = 'public' AND b.status IN ('held', 'expired') AND b.start_at > ?2 ORDER BY b.created_at DESC LIMIT ?3`, now, MAX_LISTED);
    return c.json(rows.map((row) => toBooking(row, now)));
  })

  .post("/bookings", allow("bookings.manage"), async (c) => {
    const input = await readBody(c, createSchema);
    const { timezone } = c.get("shop");
    assertBookableDate(input.date, timezone);
    const slot = resolveSlot(await loadSetup(c.get("tenant")), input, timezone);
    const pricePaise = input.pricePaise ?? slot.quote.totalPaise;
    if (pricePaise !== slot.quote.totalPaise) assertAllowed(c, "price.override");
    return saveOnce(c, newStaffBooking(c, slot, { id: input.id, name: input.name, phone: input.phone, note: input.note, pricePaise }));
  })
  .post("/blocks", allow("bookings.manage"), async (c) => {
    const input = await readBody(c, blockSchema);
    const { timezone } = c.get("shop");
    assertBookableDate(input.date, timezone);
    const slot = resolveSlot(await loadSetup(c.get("tenant")), input, timezone);
    return saveOnce(c, newStaffBooking(c, slot, { id: input.id, name: "", phone: "", note: input.note, pricePaise: 0 }, { kind: "block" }));
  })
  .get("/bookings/:id", allow("bookings.view"), async (c) => c.json(await detail(c, c.req.param("id"))))
  .post("/bookings/:id/confirm", allow("bookings.manage"), async (c) => {
    const { version } = await readBody(c, z.strictObject({ version: versionField }));
    const tenant = c.get("tenant");
    const [booking, setup] = await Promise.all([getBooking(tenant, c.req.param("id")), loadSetup(tenant)]);
    const resource = setup.resources.find((item) => item.id === booking.resourceId);
    if (!resource) throw notFound();
    if (booking.endAt <= Date.now()) throw badInput("This time has already passed.");
    await confirmBooking(tenant, booking, version, resource, Date.now());
    await audit(tenant, userId(c), "Confirmed booking", booking.id);
    return c.json(await detail(c, booking.id));
  })
  .post("/bookings/:id/cancel", allow("bookings.manage"), async (c) => {
    const { version } = await readBody(c, z.strictObject({ version: versionField }));
    const id = c.req.param("id");
    await getBooking(c.get("tenant"), id);
    await closeBooking(c.get("tenant"), id, version, "cancelled");
    await audit(c.get("tenant"), userId(c), "Cancelled booking", id);
    return c.json(await detail(c, id));
  })
  .post("/bookings/:id/no-show", allow("bookings.manage"), async (c) => {
    const { version } = await readBody(c, z.strictObject({ version: versionField }));
    const booking = await getBooking(c.get("tenant"), c.req.param("id"));
    if (booking.kind === "block" || booking.startAt > Date.now()) throw badInput("Mark a no-show after the start time.");
    await closeBooking(c.get("tenant"), booking.id, version, "no_show");
    await audit(c.get("tenant"), userId(c), "Marked no-show", booking.id);
    return c.json(await detail(c, booking.id));
  })
  .post("/bookings/:id/move", allow("bookings.manage"), async (c) => {
    const { version, ...target } = await readBody(c, z.strictObject({ version: versionField, ...slotFields }));
    const { timezone } = c.get("shop");
    assertBookableDate(target.date, timezone);
    const tenant = c.get("tenant");
    const [booking, setup] = await Promise.all([getBooking(tenant, c.req.param("id")), loadSetup(tenant)]);
    const slot = resolveSlot(setup, target, timezone);
    await moveBooking(tenant, booking.id, version, slot, booking.kind === "block" ? 0 : slot.quote.totalPaise, Date.now());
    await audit(tenant, userId(c), "Moved booking", booking.id);
    return c.json(await detail(c, booking.id));
  })
  .post("/bookings/:id/payments", allow("payments.take"), async (c) => {
    const input = await readBody(c, z.strictObject({ id: z.uuid(), kind: z.enum(["payment", "refund"]), amountPaise: z.int().min(1).max(MAX_PRICE_PAISE), method: methodField }));
    if (input.kind === "refund") assertAllowed(c, "payments.correct");
    const tenant = c.get("tenant");
    const booking = await getBooking(tenant, c.req.param("id"));
    if (booking.kind === "block") throw badInput();
    await recordPayment(tenant, {
      ...input, source: { module: SOURCE, id: booking.id }, capPaise: chargePaise(booking.status, booking.pricePaise, booking.paidPaise),
      localDate: localDate(Date.now(), c.get("shop").timezone), userId: userId(c),
    });
    await audit(tenant, userId(c), input.kind === "refund" ? "Recorded refund" : "Recorded payment", booking.id);
    return c.json(await detail(c, booking.id), 201);
  })
  .post("/bookings/:id/payments/:paymentId/reverse", allow("payments.correct"), async (c) => {
    const { id } = await readBody(c, z.strictObject({ id: z.uuid() }));
    const bookingId = c.req.param("id");
    await reversePayment(c.get("tenant"), {
      id, paymentId: c.req.param("paymentId"), source: { module: SOURCE, id: bookingId }, localDate: localDate(Date.now(), c.get("shop").timezone), userId: userId(c),
    });
    await audit(c.get("tenant"), userId(c), "Corrected payment", bookingId);
    return c.json(await detail(c, bookingId));
  })

  .post("/series/preview", allow("bookings.manage"), async (c) => {
    const input = await readBody(c, z.strictObject(seriesFields));
    const { timezone } = c.get("shop");
    assertBookableDate(input.date, timezone);
    const tenant = c.get("tenant");
    const setup = await loadSetup(tenant);
    const slots = seriesDates(input).map((date) => ({ date, slot: tryResolve(() => resolveSlot(setup, { ...input, date }, timezone)) }));
    const open = slots.flatMap((item) => item.slot ?? []);
    const last = open.at(-1);
    const busy = open[0] && last ? await busyUnits(tenant, open[0].startAt, last.endAt, Date.now()) : new Set<string>();
    return c.json<SeriesPreview>({
      dates: slots.map(({ date, slot }) => ({ date, free: slot !== null && isFree(busy, slot.resource.spaceIds, slot.startAt, slot.endAt) })),
      pricePaise: open[0]?.quote.totalPaise ?? 0,
    });
  })
  .post("/series", allow("bookings.manage"), async (c) => {
    const input = await readBody(c, seriesSchema);
    const { timezone } = c.get("shop");
    assertBookableDate(input.date, timezone);
    const tenant = c.get("tenant");
    const existing = () => tenant.first("SELECT id FROM bk_bookings WHERE shop_id = ?1 AND series_id = ?2 LIMIT 1", input.id);
    if (await existing()) return c.json({ ok: true }, 201);
    const setup = await loadSetup(tenant);
    const dates = seriesDates(input).filter((date) => !input.skipDates.includes(date));
    if (!dates.length) throw badInput("Pick at least one free date.");
    await insertBookings(tenant, dates.map((date) => {
      const slot = resolveSlot(setup, { ...input, date }, timezone);
      return newStaffBooking(c, slot, { id: newId(), name: input.name, phone: input.phone, note: input.note, pricePaise: slot.quote.totalPaise }, { seriesId: input.id });
    }), Date.now());
    await audit(tenant, userId(c), "Created regular booking", `${dates.length} dates`);
    return c.json({ ok: true }, 201);
  })
  .post("/series/:id/cancel", allow("bookings.manage"), async (c) => {
    const cancelled = await cancelSeries(c.get("tenant"), c.req.param("id"), Date.now());
    if (!cancelled) throw notFound();
    await audit(c.get("tenant"), userId(c), "Cancelled regular booking", `${cancelled} dates`);
    return c.json({ cancelled });
  })

  .get("/customers/:id", allow("customers.view"), async (c) => {
    const tenant = c.get("tenant");
    const now = Date.now();
    const customer = await tenant.first<Pick<CustomerDetail, "id" | "name" | "phone">>("SELECT id, name, phone FROM customers WHERE shop_id = ?1 AND id = ?2", c.req.param("id"));
    if (!customer) throw notFound();
    const rows = await tenant.all<BookingRow>(`SELECT ${BOOKING_COLUMNS} ${BOOKING_FROM} WHERE b.shop_id = ?1 AND b.customer_id = ?2 ORDER BY b.start_at DESC LIMIT ?3`, customer.id, MAX_LISTED);
    const bookings = rows.map((row) => toBooking(row, now));
    const played = bookings.filter((booking) => booking.startAt <= now);
    return c.json<CustomerDetail>({ ...customer, bookings, duePaise: played.reduce((sum, booking) => sum + Math.max(0, duePaise(booking.status, booking.pricePaise, booking.paidPaise)), 0) });
  })
  .get("/reports", allow("reports.view"), async (c) => {
    const { from, to } = readQuery(c, z.object({ from: dateField, to: dateField }));
    if (to < from || addDays(from, MAX_REPORT_DAYS) < to) throw badInput("Pick up to 3 months at a time.");
    return c.json(await buildReport(c.get("tenant"), from, to, c.get("shop").timezone, Date.now()));
  });

/** A date in a series may simply be a closed day; that counts as not free. */
function tryResolve(resolve: () => ResolvedSlot): ResolvedSlot | null {
  try {
    return resolve();
  } catch {
    return null;
  }
}
