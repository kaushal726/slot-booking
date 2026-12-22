/** Dates are `YYYY-MM-DD` in the shop's timezone. A business minute counts from midnight of the business date and may pass 1440. */
export const MINUTE_MS = 60_000;
export const DAY_MINUTES = 1440;
export const DAY_MS = DAY_MINUTES * MINUTE_MS;

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Sunday. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Wall-clock time at `ms` in the zone, written as if it were UTC. */
function wallClockMs(ms: number, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(ms);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
}

export function localDate(ms: number, timezone: string): string {
  return new Date(wallClockMs(ms, timezone)).toISOString().slice(0, 10);
}

/** UTC time of a business minute on a business date. */
export function toUtcMs(date: string, minute: number, timezone: string): number {
  const wall = Date.parse(`${date}T00:00:00Z`) + minute * MINUTE_MS;
  const firstGuess = wall - (wallClockMs(wall, timezone) - wall);
  return wall - (wallClockMs(firstGuess, timezone) - firstGuess);
}

export function toBusinessMinute(ms: number, date: string, timezone: string): number {
  return Math.round((wallClockMs(ms, timezone) - Date.parse(`${date}T00:00:00Z`)) / MINUTE_MS);
}

/** 1110 -> "6:30 PM". Minutes past midnight wrap to the next day's clock. */
export function formatMinute(minute: number): string {
  const inDay = ((minute % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const hour = Math.floor(inDay / 60);
  const rest = inDay % 60;
  return `${hour % 12 || 12}${rest ? `:${String(rest).padStart(2, "0")}` : ""} ${hour < 12 ? "AM" : "PM"}`;
}

export function formatDate(date: string, options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }): string {
  return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(Date.parse(`${date}T00:00:00Z`));
}

export function addMonths(ms: number, months: number): number {
  const from = new Date(ms);
  const target = new Date(ms);
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(from.getUTCDate(), lastDay));
  return target.getTime();
}
