import type { TenantDb } from "../../../packages/core/server/tenantDb.ts";
import type { PaymentMethod } from "../../../packages/core/shared/types.ts";
import { addDays, DAY_MINUTES, MINUTE_MS, toBusinessMinute, weekdayOf } from "../../../packages/core/shared/time.ts";
import { duePaise, UNIT_MINUTES } from "../shared/rules.ts";
import type { Report } from "../shared/types.ts";
import { BOOKING_COLUMNS, BOOKING_FROM, type BookingRow } from "./bookings.ts";
import { loadSetup } from "./setup.ts";
import { toBooking } from "./view.ts";

const MAX_DUES = 200;

export async function buildReport(tenant: TenantDb, from: string, to: string, timezone: string, now: number): Promise<Report> {
  const [money, counts, spans, due, setup] = await Promise.all([
    tenant.all<{ date: string; method: PaymentMethod; paise: number }>(
      "SELECT local_date AS date, method, SUM(effect_paise) AS paise FROM payments WHERE shop_id = ?1 AND local_date BETWEEN ?2 AND ?3 GROUP BY local_date, method ORDER BY local_date", from, to),
    tenant.first<{ bookings: number; noShows: number }>(
      `SELECT COUNT(*) AS bookings, COALESCE(SUM(status = 'no_show'), 0) AS noShows FROM bk_bookings
       WHERE shop_id = ?1 AND kind = 'booking' AND status IN ('confirmed', 'no_show') AND business_date BETWEEN ?2 AND ?3`, from, to),
    tenant.all<{ startAt: number; endAt: number; date: string; spaces: number }>(
      `SELECT b.start_at AS startAt, b.end_at AS endAt, b.business_date AS date, (SELECT COUNT(*) FROM bk_resource_spaces s WHERE s.shop_id = ?1 AND s.resource_id = b.resource_id) AS spaces
       FROM bk_bookings b WHERE b.shop_id = ?1 AND b.kind = 'booking' AND b.status IN ('confirmed', 'no_show') AND b.business_date BETWEEN ?2 AND ?3`, from, to),
    tenant.all<BookingRow>(
      `SELECT * FROM (SELECT ${BOOKING_COLUMNS} ${BOOKING_FROM} WHERE b.shop_id = ?1 AND b.kind = 'booking' AND b.status = 'confirmed' AND b.start_at <= ?2)
       WHERE pricePaise > paidPaise ORDER BY startAt DESC LIMIT ?3`, now, MAX_DUES),
    loadSetup(tenant),
  ]);

  const collected = { cash: 0, upi: 0, card: 0, total: 0 };
  const days = new Map<string, number>();
  for (let date = from; date <= to; date = addDays(date, 1)) days.set(date, 0);
  for (const row of money) {
    collected[row.method] += row.paise;
    collected.total += row.paise;
    days.set(row.date, (days.get(row.date) ?? 0) + row.paise);
  }

  const activeSpaces = new Set(setup.resources.filter((resource) => resource.active).flatMap((resource) => resource.spaceIds)).size;
  let openMinutes = 0;
  for (const date of days.keys()) {
    const hours = setup.hours[weekdayOf(date)];
    if (hours && !hours.closed) openMinutes += (hours.close - hours.open) * activeSpaces;
  }

  let bookedMinutes = 0;
  const byHour = new Map<number, number>();
  for (const span of spans) {
    bookedMinutes += ((span.endAt - span.startAt) / MINUTE_MS) * span.spaces;
    const start = toBusinessMinute(span.startAt, span.date, timezone);
    const end = start + (span.endAt - span.startAt) / MINUTE_MS;
    for (let minute = start; minute < end; minute += UNIT_MINUTES) {
      const hour = Math.floor((minute % DAY_MINUTES) / 60);
      byHour.set(hour, (byHour.get(hour) ?? 0) + UNIT_MINUTES * span.spaces);
    }
  }

  return {
    collected,
    byDay: [...days].map(([date, paise]) => ({ date, paise })),
    bookings: counts?.bookings ?? 0,
    noShows: counts?.noShows ?? 0,
    bookedMinutes, openMinutes,
    byHour: [...byHour].map(([hour, minutes]) => ({ hour, minutes })).sort((a, b) => a.hour - b.hour),
    dues: due.filter((row) => duePaise(row.status, row.pricePaise, row.paidPaise) > 0).map((row) => toBooking(row, now)),
  };
}
