import { PiPhoneBold, PiWhatsappLogoBold } from "react-icons/pi";
import { Badge } from "../../../packages/ui/src/index.tsx";
import { useApi } from "../../../packages/core/web/api.ts";
import { useShop } from "../../../packages/core/web/context.tsx";
import { displayPhone, rupees, whatsappLink } from "../../../packages/core/shared/format.ts";
import { addDays, DAY_MINUTES, formatDate, formatMinute, toBusinessMinute, weekdayOf } from "../../../packages/core/shared/time.ts";
import { duePaise } from "../shared/rules.ts";
import type { Booking, Setup } from "../shared/types.ts";

export const REFRESH_MS = 30_000;
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function useSetup() {
  return useApi<Setup>(`${useShop().api}/booking/setup`);
}

export function dayLabel(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  return formatDate(date);
}

export function timeRange(booking: Pick<Booking, "startAt" | "endAt" | "businessDate">, timezone: string): string {
  return `${formatMinute(toBusinessMinute(booking.startAt, booking.businessDate, timezone))} – ${formatMinute(toBusinessMinute(booking.endAt, booking.businessDate, timezone))}`;
}

export const durationLabel = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${minutes / 60} hr`);

/** Times to choose from while the venue is open that day, in half-hour steps. */
export function timeOptions(setup: Setup, date: string): { value: number; label: string }[] {
  const day = setup.hours[weekdayOf(date)];
  if (!day || day.closed) return [];
  const options = [];
  for (let minute = day.open; minute < day.close; minute += 30) options.push({ value: minute, label: `${formatMinute(minute)}${minute >= DAY_MINUTES ? " (night)" : ""}` });
  return options;
}

export function BookingBadge({ booking }: { booking: Booking }) {
  if (booking.kind === "block") return <Badge>Blocked</Badge>;
  if (booking.status === "held") return <Badge tone="warn">Waiting</Badge>;
  if (booking.status === "expired") return <Badge>Hold ended</Badge>;
  if (booking.status === "cancelled") return <Badge tone="bad">Cancelled</Badge>;
  if (booking.status === "no_show") return <Badge tone="bad">No-show</Badge>;
  const due = duePaise(booking.status, booking.pricePaise, booking.paidPaise);
  return due > 0 ? <Badge tone="accent">{rupees(due)} due</Badge> : <Badge tone="good">Paid</Badge>;
}

export function ContactButtons({ phone, message }: { phone: string; message: string }) {
  return (
    <div className="row">
      <a className="btn grow" href={`tel:+${phone}`} aria-label={`Call ${displayPhone(phone)}`}><PiPhoneBold /> Call</a>
      <a className="btn btn--whatsapp grow" href={whatsappLink(phone, message)} target="_blank" rel="noopener noreferrer"><PiWhatsappLogoBold /> WhatsApp</a>
    </div>
  );
}

export function DateStrip({ from, days, value, today, onChange }: { from: string; days: number; value: string; today: string; onChange: (date: string) => void }) {
  return (
    <div className="card dates" role="group" aria-label="Date">
      {Array.from({ length: days }, (_, index) => addDays(from, index)).map((date) => (
        <button key={date} type="button" className="date" aria-pressed={date === value} aria-label={formatDate(date, { weekday: "long", day: "numeric", month: "long" })} onClick={() => onChange(date)}
          ref={date === value ? (node) => node?.scrollIntoView({ block: "nearest", inline: "center" }) : undefined}>
          <span>{date === today ? "Today" : formatDate(date, { weekday: "short" })}</span><strong>{formatDate(date, { day: "numeric" })}</strong><span>{formatDate(date, { month: "short" })}</span>
        </button>
      ))}
    </div>
  );
}
