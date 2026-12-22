/*
 * Every write to bookings goes through here. Rules that keep it safe:
 *  - bk_units has one row per space per 15 minutes, so the database itself refuses an overlap and the whole batch rolls back.
 *  - A change first claims the booking (`WHERE version = ?`) and stamps it with a random op id. Every later statement
 *    in the batch applies only if that stamp is there, so a request working from old data changes nothing.
 */
import { ApiError, badInput, notFound, stale } from "../../../packages/core/server/http.ts";
import { newId } from "../../../packages/core/server/ids.ts";
import type { TenantDb } from "../../../packages/core/server/tenantDb.ts";
import { toUtcMs } from "../../../packages/core/shared/time.ts";
import { isWithinHours, MAX_BOOKING_MINUTES, quote, UNIT_MINUTES, unitStarts, type BookingStatus, type Quote } from "../shared/rules.ts";
import type { Booking, Resource, Setup } from "../shared/types.ts";

export interface Slot { resourceId: string; date: string; start: number; end: number }
export interface ResolvedSlot extends Slot { resource: Resource; startAt: number; endAt: number; quote: Quote }

export function resolveSlot(setup: Setup, slot: Slot, timezone: string): ResolvedSlot {
  const resource = setup.resources.find((item) => item.id === slot.resourceId && item.active);
  if (!resource) throw notFound();
  const length = slot.end - slot.start;
  if (slot.start % UNIT_MINUTES || slot.end % UNIT_MINUTES || length < UNIT_MINUTES || length > MAX_BOOKING_MINUTES) throw badInput();
  if (!isWithinHours(setup.hours, slot.date, slot.start, slot.end)) throw badInput("The venue is closed at this time.");
  return {
    ...slot, resource,
    startAt: toUtcMs(slot.date, slot.start, timezone),
    endAt: toUtcMs(slot.date, slot.end, timezone),
    quote: quote({ ...slot, ratePaise: resource.ratePaise, rules: setup.priceRules }),
  };
}

export interface NewBooking {
  id: string; slot: ResolvedSlot; kind: Booking["kind"]; status: "held" | "confirmed"; source: Booking["source"];
  name: string; phone: string; note: string; pricePaise: number; seriesId: string | null; holdExpiresAt: number | null; tokenHash: string | null; userId: string | null;
}

type Unit = [spaceId: string, start: number, bookingId: string];
const unitsOf = (slot: ResolvedSlot, bookingId: string): Unit[] =>
  slot.resource.spaceIds.flatMap((space) => unitStarts(slot.startAt, slot.endAt).map((start): Unit => [space, start, bookingId]));

const IN_TARGET = `(SELECT u.booking_id FROM json_each(?2) j JOIN bk_units u
  ON u.shop_id = ?1 AND u.space_id = json_extract(j.value, '$[0]') AND u.unit_start = json_extract(j.value, '$[1]'))`;

/** Frees time still occupied by requests nobody confirmed. Running it with each booking means no scheduled job is needed. */
function clearExpiredHolds(tenant: TenantDb, units: Unit[], now: number, exceptId = ""): D1PreparedStatement[] {
  const target = JSON.stringify(units);
  return [
    tenant.sql(`UPDATE bk_bookings SET status = 'expired', version = version + 1, last_op = 'expired' WHERE shop_id = ?1 AND status = 'held' AND hold_expires_at <= ?3 AND id <> ?4 AND id IN ${IN_TARGET}`, target, now, exceptId),
    tenant.sql(`DELETE FROM bk_units WHERE shop_id = ?1 AND booking_id IN (SELECT id FROM bk_bookings WHERE shop_id = ?1 AND status = 'expired' AND id IN ${IN_TARGET})`, target),
  ];
}

const insertUnits = (tenant: TenantDb, units: Unit[]) => tenant.sql(
  `INSERT INTO bk_units (shop_id, space_id, unit_start, booking_id)
   SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(?2)`, JSON.stringify(units));

export const slotTaken = () => new ApiError(409, "This slot is no longer available. Please pick another time.", "slot_taken");

async function runBatch(tenant: TenantDb, statements: D1PreparedStatement[]): Promise<D1Result[]> {
  try {
    return await tenant.batch(statements);
  } catch (error) {
    if (String(error).includes("UNIQUE constraint failed: bk_units")) throw slotTaken();
    throw error;
  }
}

export const upsertCustomer = (tenant: TenantDb, name: string, phone: string, now: number) => tenant.sql(
  "INSERT INTO customers (shop_id, id, name, phone, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (shop_id, phone) DO UPDATE SET name = excluded.name", newId(), name, phone, now);

/** Saves all the bookings or none of them. */
export async function insertBookings(tenant: TenantDb, bookings: NewBooking[], now: number): Promise<void> {
  const first = bookings[0];
  if (!first) return;
  const units = bookings.flatMap((booking) => unitsOf(booking.slot, booking.id));
  const rows = bookings.map((b) => ({
    id: b.id, resource: b.slot.resource.id, kind: b.kind, status: b.status, source: b.source, series: b.seriesId, name: b.name, phone: b.phone, note: b.note,
    date: b.slot.date, startAt: b.slot.startAt, endAt: b.slot.endAt, price: b.pricePaise, lines: JSON.stringify(b.slot.quote.lines), hold: b.holdExpiresAt, token: b.tokenHash, user: b.userId,
  }));
  // A visitor's request becomes a customer only when the venue confirms it, so strangers can't fill or rename the customer list.
  const isCustomer = first.kind === "booking" && first.status === "confirmed" && first.phone !== "";
  const field = (name: string) => `json_extract(j.value, '$.${name}')`;
  await runBatch(tenant, [
    ...(isCustomer ? [upsertCustomer(tenant, first.name, first.phone, now)] : []),
    ...clearExpiredHolds(tenant, units, now),
    tenant.sql(
      `INSERT INTO bk_bookings (shop_id, id, resource_id, kind, status, source, series_id, customer_id, contact_name, contact_phone, note, business_date, start_at, end_at,
         price_paise, price_lines, hold_expires_at, public_token_hash, last_op, created_by, created_at)
       SELECT ?1, ${field("id")}, ${field("resource")}, ${field("kind")}, ${field("status")}, ${field("source")}, ${field("series")},
         CASE WHEN ?4 = 1 THEN (SELECT id FROM customers WHERE shop_id = ?1 AND phone = ${field("phone")}) END,
         ${field("name")}, ${field("phone")}, ${field("note")}, ${field("date")}, ${field("startAt")}, ${field("endAt")},
         ${field("price")}, ${field("lines")}, ${field("hold")}, ${field("token")}, 'create', ${field("user")}, ?3
       FROM json_each(?2) j`, JSON.stringify(rows), now, isCustomer ? 1 : 0),
    insertUnits(tenant, units),
  ]);
}

export interface BookingRow extends Booking { customerId: string | null; priceLines: string }

export const BOOKING_COLUMNS = `b.id, b.resource_id AS resourceId, r.name AS resourceName, b.kind, b.status, b.source, b.series_id AS seriesId, b.customer_id AS customerId,
  b.contact_name AS name, b.contact_phone AS phone, b.note, b.business_date AS businessDate, b.start_at AS startAt, b.end_at AS endAt, b.price_paise AS pricePaise,
  b.price_lines AS priceLines, b.hold_expires_at AS holdExpiresAt, b.version, b.created_at AS createdAt,
  (SELECT COALESCE(SUM(p.effect_paise), 0) FROM payments p WHERE p.shop_id = b.shop_id AND p.source_module = 'booking' AND p.source_id = b.id) AS paidPaise`;
export const BOOKING_FROM = "FROM bk_bookings b JOIN bk_resources r ON r.shop_id = b.shop_id AND r.id = b.resource_id";

export async function getBooking(tenant: TenantDb, id: string): Promise<BookingRow> {
  const row = await tenant.first<BookingRow>(`SELECT ${BOOKING_COLUMNS} ${BOOKING_FROM} WHERE b.shop_id = ?1 AND b.id = ?2`, id);
  if (!row) throw notFound();
  return row;
}

const CLAIMED = "EXISTS (SELECT 1 FROM bk_bookings WHERE shop_id = ?1 AND id = ?2 AND last_op = ?3)";
const deleteUnitsIfClaimed = (tenant: TenantDb, id: string, op: string) => tenant.sql(`DELETE FROM bk_units WHERE shop_id = ?1 AND booking_id = ?2 AND ${CLAIMED}`, id, op);
const insertUnitsIfClaimed = (tenant: TenantDb, id: string, op: string, units: Unit[]) => tenant.sql(
  `INSERT INTO bk_units (shop_id, space_id, unit_start, booking_id)
   SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]'), ?2 FROM json_each(?4) WHERE ${CLAIMED}`, id, op, JSON.stringify(units));

/** Confirms a request. If its hold ran out, it still works as long as nobody has taken the slot since. */
export async function confirmBooking(tenant: TenantDb, booking: BookingRow, version: number, resource: Resource, now: number): Promise<void> {
  const op = newId();
  const units = resource.spaceIds.flatMap((space) => unitStarts(booking.startAt, booking.endAt).map((start): Unit => [space, start, booking.id]));
  const results = await runBatch(tenant, [
    ...clearExpiredHolds(tenant, units, now, booking.id),
    tenant.sql("UPDATE bk_bookings SET status = 'confirmed', hold_expires_at = NULL, version = version + 1, last_op = ?3 WHERE shop_id = ?1 AND id = ?2 AND version = ?4 AND status IN ('held', 'expired')", booking.id, op, version),
    deleteUnitsIfClaimed(tenant, booking.id, op),
    insertUnitsIfClaimed(tenant, booking.id, op, units),
    tenant.sql(`INSERT INTO customers (shop_id, id, name, phone, created_at) SELECT ?1, ?4, ?5, ?6, ?7 WHERE ${CLAIMED} ON CONFLICT (shop_id, phone) DO NOTHING`, booking.id, op, newId(), booking.name, booking.phone, now),
    tenant.sql("UPDATE bk_bookings SET customer_id = (SELECT id FROM customers WHERE shop_id = ?1 AND phone = ?4) WHERE shop_id = ?1 AND id = ?2 AND last_op = ?3", booking.id, op, booking.phone),
  ]);
  if (!results[2]?.meta.changes) throw stale();
}

export async function moveBooking(tenant: TenantDb, id: string, version: number, slot: ResolvedSlot, pricePaise: number, now: number): Promise<void> {
  const op = newId();
  const units = unitsOf(slot, id);
  const results = await runBatch(tenant, [
    ...clearExpiredHolds(tenant, units, now, id),
    tenant.sql(
      `UPDATE bk_bookings SET resource_id = ?5, business_date = ?6, start_at = ?7, end_at = ?8, price_paise = ?9, price_lines = ?10, version = version + 1, last_op = ?3
       WHERE shop_id = ?1 AND id = ?2 AND version = ?4 AND status = 'confirmed'`,
      id, op, version, slot.resource.id, slot.date, slot.startAt, slot.endAt, pricePaise, JSON.stringify(slot.quote.lines)),
    deleteUnitsIfClaimed(tenant, id, op),
    insertUnitsIfClaimed(tenant, id, op, units),
  ]);
  if (!results[2]?.meta.changes) throw stale();
}

/** Cancelling frees the time. A no-show keeps it, because the slot was used up. */
export async function closeBooking(tenant: TenantDb, id: string, version: number, status: Extract<BookingStatus, "cancelled" | "no_show">): Promise<void> {
  const op = newId();
  const from = status === "cancelled" ? "('held', 'expired', 'confirmed')" : "('confirmed')";
  const [updated] = await tenant.batch([
    tenant.sql(`UPDATE bk_bookings SET status = ?5, hold_expires_at = NULL, version = version + 1, last_op = ?3 WHERE shop_id = ?1 AND id = ?2 AND version = ?4 AND status IN ${from}`, id, op, version, status),
    ...(status === "cancelled" ? [deleteUnitsIfClaimed(tenant, id, op)] : []),
  ]);
  if (!updated?.meta.changes) throw stale();
}

export async function cancelSeries(tenant: TenantDb, seriesId: string, now: number): Promise<number> {
  const op = newId();
  const [updated] = await tenant.batch([
    tenant.sql("UPDATE bk_bookings SET status = 'cancelled', version = version + 1, last_op = ?3 WHERE shop_id = ?1 AND series_id = ?2 AND start_at > ?4 AND status = 'confirmed'", seriesId, op, now),
    tenant.sql("DELETE FROM bk_units WHERE shop_id = ?1 AND booking_id IN (SELECT id FROM bk_bookings WHERE shop_id = ?1 AND series_id = ?2 AND last_op = ?3)", seriesId, op),
  ]);
  return updated?.meta.changes ?? 0;
}

/** Occupied 15-minute units, ignoring requests whose hold has run out. Keys are `space:start`. */
export async function busyUnits(tenant: TenantDb, from: number, to: number, now: number): Promise<Set<string>> {
  const rows = await tenant.all<{ space: string; start: number }>(
    `SELECT u.space_id AS space, u.unit_start AS start FROM bk_units u JOIN bk_bookings b ON b.shop_id = u.shop_id AND b.id = u.booking_id
     WHERE u.shop_id = ?1 AND u.space_id IN (SELECT id FROM bk_spaces WHERE shop_id = ?1) AND u.unit_start >= ?2 AND u.unit_start < ?3
       AND NOT (b.status = 'held' AND b.hold_expires_at <= ?4)`, from, to, now);
  return new Set(rows.map((row) => `${row.space}:${row.start}`));
}

export const isFree = (busy: Set<string>, spaceIds: string[], startAt: number, endAt: number) =>
  unitStarts(startAt, endAt).every((start) => spaceIds.every((space) => !busy.has(`${space}:${start}`)));
