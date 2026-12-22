/* Pure booking rules, used by the server to decide and by the screens to preview. */
import { DAY_MINUTES, MINUTE_MS, weekdayOf } from "../../../packages/core/shared/time.ts";

export const UNIT_MINUTES = 15;
export const UNIT_MS = UNIT_MINUTES * MINUTE_MS;
export const MAX_BOOKING_MINUTES = 12 * 60;

/** One entry per weekday, Sunday first. `close` above 1440 means it closes after midnight. */
export interface DayHours { open: number; close: number; closed: boolean }

/** The first rule that matches a quarter hour sets its price; otherwise the resource's own rate applies. */
export interface PriceRule { label: string; resourceId: string | null; weekdays: number[]; start: number; end: number; ratePaise: number }

export interface PriceLine { label: string; minutes: number; ratePaise: number; amountPaise: number }
export interface Quote { totalPaise: number; lines: PriceLine[] }

export type BookingStatus = "held" | "confirmed" | "no_show" | "cancelled" | "expired";

/** Latest minute a booking on this date may end. Runs on past midnight when the next day opens at midnight. */
export function latestEnd(hours: DayHours[], date: string): number {
  const weekday = weekdayOf(date);
  const today = hours[weekday];
  const next = hours[(weekday + 1) % 7];
  if (!today || today.closed) return 0;
  return today.close === DAY_MINUTES && next && !next.closed && next.open === 0 ? DAY_MINUTES + next.close : today.close;
}

export function isWithinHours(hours: DayHours[], date: string, start: number, end: number): boolean {
  const today = hours[weekdayOf(date)];
  return Boolean(today && !today.closed && start >= today.open && start < today.close && end <= latestEnd(hours, date));
}

export function slotStarts(day: DayHours | undefined, slotMinutes: number): number[] {
  if (!day || day.closed) return [];
  const starts: number[] = [];
  for (let start = day.open; start + slotMinutes <= day.close; start += slotMinutes) starts.push(start);
  return starts;
}

const inRange = (rule: PriceRule, minute: number) =>
  (minute >= rule.start && minute < rule.end) || (minute >= DAY_MINUTES && minute - DAY_MINUTES >= rule.start && minute - DAY_MINUTES < rule.end);

export function quote(input: { date: string; start: number; end: number; resourceId: string; ratePaise: number; rules: PriceRule[] }): Quote {
  const weekday = weekdayOf(input.date);
  const lines: PriceLine[] = [];
  for (let minute = input.start; minute < input.end; minute += UNIT_MINUTES) {
    const rule = input.rules.find((item) => (item.resourceId === null || item.resourceId === input.resourceId) && item.weekdays.includes(weekday) && inRange(item, minute));
    const label = rule?.label ?? "Standard";
    const ratePaise = rule?.ratePaise ?? input.ratePaise;
    const last = lines.at(-1);
    if (last && last.label === label && last.ratePaise === ratePaise) last.minutes += UNIT_MINUTES;
    else lines.push({ label, minutes: UNIT_MINUTES, ratePaise, amountPaise: 0 });
  }
  for (const line of lines) line.amountPaise = Math.round((line.ratePaise * line.minutes) / 60);
  return { totalPaise: lines.reduce((sum, line) => sum + line.amountPaise, 0), lines };
}

/** What a booking is charged. A no-show keeps whatever was already paid and owes nothing more. */
export function chargePaise(status: BookingStatus, pricePaise: number, paidPaise: number): number {
  if (status === "confirmed") return pricePaise;
  return status === "no_show" ? paidPaise : 0;
}

/** Positive: the customer owes. Negative: the venue owes a refund. */
export const duePaise = (status: BookingStatus, pricePaise: number, paidPaise: number) => chargePaise(status, pricePaise, paidPaise) - paidPaise;

export function unitStarts(startAt: number, endAt: number): number[] {
  const units: number[] = [];
  for (let at = startAt; at < endAt; at += UNIT_MS) units.push(at);
  return units;
}
