import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { PiCalendarPlusDuotone, PiMoonStarsDuotone, PiPlusBold, PiShareNetworkBold } from "react-icons/pi";
import { Button, Card, EmptyState, ErrorCard, IconButton, LoadingCard, PageTitle, useToast } from "../../../packages/ui/src/index.tsx";
import { useApi } from "../../../packages/core/web/api.ts";
import { useBrand, useShop } from "../../../packages/core/web/context.tsx";
import { addDays, formatDate, formatMinute, localDate, toBusinessMinute, weekdayOf } from "../../../packages/core/shared/time.ts";
import { duePaise, latestEnd, slotStarts } from "../shared/rules.ts";
import type { Booking, DayView, Resource, Setup } from "../shared/types.ts";
import { BookingForm, type FormStart } from "./BookingForm.tsx";
import { BookingSheet } from "./BookingSheet.tsx";
import { DateStrip, REFRESH_MS, timeRange, useSetup } from "./shared.tsx";

const PIXELS_PER_MINUTE = 1.05;
const DAYS_BACK = 3;
const DAYS_SHOWN = 34;
const SCROLL_LEAD_MINUTES = 60;

function blockLook(booking: Booking): string {
  if (booking.kind === "block" || booking.status === "no_show") return "off";
  if (booking.status === "held") return "held";
  return duePaise(booking.status, booking.pricePaise, booking.paidPaise) > 0 ? "due" : "paid";
}

function DayGrid({ setup, day, today, timezone, onNew, onOpen }: { setup: Setup; day: DayView; today: string; timezone: string; onNew: (start: FormStart) => void; onOpen: (id: string) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const hours = setup.hours[weekdayOf(day.date)];
  const spans = day.bookings.map((booking) => ({ booking, start: toBusinessMinute(booking.startAt, day.date, timezone), end: toBusinessMinute(booking.endAt, day.date, timezone) }));
  const inUse = new Set(day.bookings.map((booking) => booking.resourceId));
  const resources = setup.resources.filter((resource) => resource.active || inUse.has(resource.id));
  const open = Math.floor((hours?.open ?? 0) / 60) * 60;
  const close = Math.max(hours?.close ?? 0, latestEnd(setup.hours, day.date));
  const nowMinute = toBusinessMinute(Date.now(), day.date, timezone);
  const showNow = nowMinute > open && nowMinute < close;
  const top = (minute: number) => (minute - open) * PIXELS_PER_MINUTE;

  useEffect(() => {
    if (day.date === today) scroller.current?.scrollTo({ top: Math.max(0, top(nowMinute - SCROLL_LEAD_MINUTES)) });
    // Only when the day changes, so a refresh never moves the page under someone's finger.
  }, [day.date]);

  const busyFor = (resource: Resource) => spans.filter(({ booking, start, end }) => end > open && start < close && setup.resources.find((item) => item.id === booking.resourceId)?.spaceIds.some((space) => resource.spaceIds.includes(space)));
  const height = (close - open) * PIXELS_PER_MINUTE;

  return (
    <div className="card grid-scroll" ref={scroller}>
      <div className="grid" style={{ gridTemplateColumns: `62px repeat(${resources.length}, minmax(112px, 1fr))` }}>
        <div className="grid__corner" />
        {resources.map((resource) => <div key={resource.id} className="grid__name">{resource.name}</div>)}
        <div className="grid__times" style={{ height }}>
          {Array.from({ length: Math.ceil((close - open) / 60) }, (_, index) => open + index * 60).map((minute) => <span key={minute} className="grid__time" style={{ top: top(minute) + 3 }}>{formatMinute(minute)}</span>)}
        </div>
        {resources.map((resource) => {
          const busy = busyFor(resource);
          return (
            <div key={resource.id} className="grid__col" style={{ height }}>
              {resource.active && slotStarts(hours, setup.slotMinutes).filter((start) => !busy.some((item) => item.start < start + setup.slotMinutes && item.end > start)).map((start) => (
                <button key={start} type="button" className="cell" aria-label={`Book ${resource.name} at ${formatMinute(start)}`} style={{ top: top(start), height: setup.slotMinutes * PIXELS_PER_MINUTE }} onClick={() => onNew({ date: day.date, resourceId: resource.id, start })}><PiPlusBold /></button>
              ))}
              {busy.map(({ booking, start, end }) => {
                const style = { top: top(Math.max(start, open)) + 2, height: (Math.min(end, close) - Math.max(start, open)) * PIXELS_PER_MINUTE - 3 };
                if (booking.resourceId !== resource.id) return <div key={booking.id} className="block block--off" style={style}>{booking.resourceName} booked</div>;
                return (
                  <button key={booking.id} type="button" className={`block block--${blockLook(booking)}`} style={style} onClick={() => onOpen(booking.id)}>
                    <strong>{booking.kind === "block" ? booking.note || "Blocked" : booking.name}</strong>
                    <span>{booking.status === "held" ? "Waiting" : booking.status === "no_show" ? "No-show" : timeRange(booking, timezone)}</span>
                  </button>
                );
              })}
              {showNow && <div className="now" style={{ top: top(nowMinute) }} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CalendarPage() {
  const { api: shopApi, account, allowed, base } = useShop();
  const brand = useBrand();
  const toast = useToast();
  const { timezone } = account.shop;
  const today = localDate(Date.now(), timezone);
  const [date, setDate] = useState(today);
  const [form, setForm] = useState<FormStart | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const setup = useSetup();
  const day = useApi<DayView>(`${shopApi}/booking/day?date=${date}`, REFRESH_MS);
  const error = setup.error ?? day.error;

  if (setup.data && setup.data.resources.length === 0) {
    return (
      <div className="page"><Card>
        <EmptyState icon={<PiCalendarPlusDuotone />} title={`Add your first ${brand.place.one.toLowerCase()}`} text="Add a name and a price per hour. Your calendar and booking link are ready right after.">
          {allowed("setup.manage") && <Link className="btn btn--primary" to={`${base}/setup`}>Set up venue</Link>}
        </EmptyState>
      </Card></div>
    );
  }
  const closed = setup.data?.hours[weekdayOf(date)]?.closed === true;
  return (
    <div className="calendar">
      <PageTitle title={date === today ? "Today" : formatDate(date)}>
        {date !== today && <Button onClick={() => setDate(today)}>Today</Button>}
        <Link className="btn btn--icon" to={`${base}/share`} aria-label="Share booking link" title="Share booking link"><PiShareNetworkBold /></Link>
        <IconButton label="New booking" className="btn btn--primary btn--icon" disabled={!setup.data} onClick={() => setForm({ date })}><PiPlusBold /></IconButton>
      </PageTitle>
      <DateStrip from={addDays(today, -DAYS_BACK)} days={DAYS_SHOWN} value={date} today={today} onChange={setDate} />
      {error && !day.data ? <ErrorCard message={error} onRetry={() => void Promise.all([setup.reload(), day.reload()])} />
        : !setup.data || !day.data ? <LoadingCard lines={6} />
          : closed && day.data.bookings.length === 0 ? <Card><EmptyState icon={<PiMoonStarsDuotone />} title="Closed on this day" text="You can change your timings in Venue setup." /></Card>
            : <DayGrid setup={setup.data} day={day.data} today={today} timezone={timezone} onNew={setForm} onOpen={setOpenId} />}
      {form && setup.data && <BookingForm setup={setup.data} today={today} initial={form} onClose={() => setForm(null)} onSaved={async (message) => { setForm(null); if (message) toast(message); await day.reload(); }} />}
      {openId && setup.data && <BookingSheet key={openId} id={openId} setup={setup.data} onClose={() => setOpenId(null)} onChanged={() => void day.reload()} />}
    </div>
  );
}
