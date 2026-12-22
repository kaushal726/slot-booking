/* The page players open from the venue's link. No sign-in. */
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { PiCalendarXDuotone, PiMapPinBold, PiMoonStarsDuotone, PiWhatsappLogoBold } from "react-icons/pi";
import { Button, Card, Chips, EmptyState, ErrorCard, Field, LoadingCard, Notice, Sheet } from "../../../packages/ui/src/index.tsx";
import { api, ApiFailure, useAction, useApi } from "../../../packages/core/web/api.ts";
import { useBrand, useConfig } from "../../../packages/core/web/context.tsx";
import { Turnstile } from "../../../packages/core/web/Turnstile.tsx";
import { rupees, whatsappLink } from "../../../packages/core/shared/format.ts";
import { DAY_MINUTES, formatDate, formatMinute } from "../../../packages/core/shared/time.ts";
import type { PublicDay, PublicSlot, PublicVenue } from "../shared/types.ts";
import { DateStrip, dayLabel, REFRESH_MS } from "./shared.tsx";

const PARTS = [{ label: "Early morning", until: 6 * 60 }, { label: "Morning", until: 12 * 60 }, { label: "Afternoon", until: 17 * 60 }, { label: "Evening", until: 21 * 60 }, { label: "Night", until: Infinity }];
const MAX_REQUEST_MINUTES = 4 * 60;

function groupByPart(slots: PublicSlot[]) {
  return PARTS.map((part, index) => ({ label: part.label, slots: slots.filter((slot) => slot.start < part.until && slot.start >= (PARTS[index - 1]?.until ?? 0)) })).filter((part) => part.slots.length > 0);
}

/** Keeps the choice one unbroken stretch: tapping next to it extends it, tapping an end removes it, anything else starts again. */
export function toggleSlot(chosen: number[], start: number, length: number): number[] {
  const first = chosen[0];
  const last = chosen.at(-1);
  if (first === undefined || last === undefined) return [start];
  if (start === last) return chosen.slice(0, -1);
  if (start === first) return chosen.slice(1);
  const fits = (chosen.length + 1) * length <= MAX_REQUEST_MINUTES;
  if (start === last + length && fits) return [...chosen, start];
  if (start === first - length && fits) return [start, ...chosen];
  return [start];
}

export function VenuePage() {
  const { slug = "" } = useParams();
  const brand = useBrand();
  const { turnstileSiteKey } = useConfig();
  const navigate = useNavigate();
  const path = `/public/booking/venues/${encodeURIComponent(slug)}`;
  const venue = useApi<PublicVenue>(path);
  const [picked, setPicked] = useState<string | null>(null);
  const [resourceId, setResourceId] = useState<string | null>(null);
  const [chosen, setChosen] = useState<number[]>([]);
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [human, setHuman] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useAction();
  const info = venue.data;
  const date = picked ?? info?.today ?? null;
  const day = useApi<PublicDay>(info?.accepting && date ? `${path}/slots?date=${date}` : null, REFRESH_MS);
  const resource = resourceId ?? info?.resources[0]?.id ?? null;
  const slots = useMemo(() => day.data?.resources.find((item) => item.id === resource)?.slots ?? [], [day.data, resource]);

  useEffect(() => { if (info) document.title = `${info.name} – book a slot`; }, [info]);
  // If someone else takes a chosen slot while the page is open, drop the choice.
  useEffect(() => { if (chosen.some((start) => slots.some((slot) => slot.start === start && !slot.free))) setChosen([]); }, [slots, chosen]);

  if (!info || !date) return <main className="center">{venue.error ? <ErrorCard message={venue.error} onRetry={venue.reload} /> : <LoadingCard />}</main>;

  const length = info.slotMinutes;
  const start = chosen[0];
  const end = start === undefined ? 0 : start + chosen.length * length;
  const total = slots.filter((slot) => chosen.includes(slot.start)).reduce((sum, slot) => sum + slot.pricePaise, 0);
  const place = info.resources.find((item) => item.id === resource)?.name ?? "";
  const free = slots.filter((slot) => slot.free);
  const pick = (change: () => void) => { change(); setChosen([]); };
  const hello = `Hi ${info.name}, I want to book a ${brand.sport} slot.`;

  const send = (event: FormEvent) => {
    event.preventDefault();
    if (start === undefined) return;
    setError(null);
    void run(async () => {
      const { token } = await api<{ token: string }>(`${path}/requests`, "POST", { resourceId: resource, date, start, end, name, phone, turnstileToken: human });
      void navigate(`/r/${token}`);
    }, (message, failure) => {
      setError(message);
      if (failure instanceof ApiFailure && failure.code === "slot_taken") { setAsking(false); setChosen([]); void day.reload(); }
    });
  };

  return (
    <div className="venue">
      <main className="page">
        <header className="card card__body stack">
          <div className="row"><span className="brandmark" aria-hidden><brand.icon /></span><div className="grow"><h1 className="wrap-text">{info.name}</h1><p className="muted small">Book a {brand.sport} slot</p></div></div>
          {info.address && <p className="row small"><PiMapPinBold aria-hidden style={{ flex: "none" }} /><span className="wrap-text">{info.address}</span></p>}
          {info.about && <p className="muted small wrap-text">{info.about}</p>}
          <a className="btn btn--whatsapp-quiet" href={whatsappLink(info.phone, hello)} target="_blank" rel="noopener noreferrer"><PiWhatsappLogoBold /> Ask on WhatsApp</a>
        </header>
        {error && !asking && <Notice tone="bad">{error}</Notice>}
        {!info.accepting ? (
          <Card><EmptyState icon={<PiCalendarXDuotone />} title="Online slots are off right now" text="Message the venue on WhatsApp to book." /></Card>
        ) : (
          <>
            <DateStrip from={info.today} days={info.daysAhead + 1} value={date} today={info.today} onChange={(next) => pick(() => setPicked(next))} />
            {info.resources.length > 1 && <Card><Chips label={brand.place.many} scroll options={info.resources.map((item) => ({ value: item.id, label: item.name }))} value={resource} onChange={(id) => pick(() => setResourceId(id))} /></Card>}
            {day.error && !day.data ? <ErrorCard message={day.error} onRetry={day.reload} /> : !day.data ? <LoadingCard lines={5} /> : free.length === 0 ? (
              <Card><EmptyState icon={<PiMoonStarsDuotone />} title={slots.length ? "All slots are booked" : "No slots to show"} text={slots.length ? "Try another day, or ask the venue on WhatsApp." : date === info.today ? "The venue is closed or done for today. Please pick another day." : "The venue is closed on this day. Please pick another day."} /></Card>
            ) : (
              <Card title={dayLabel(date, info.today)} action={<span className="badge badge--good">{free.length} free</span>}>
                <div className="stack">
                  {groupByPart(slots).map((part) => (
                    <section key={part.label} className="stack stack--tight" aria-label={part.label}>
                      <p className="label">{part.label}</p>
                      <div className="slots">
                        {part.slots.map((slot) => (
                          <button key={slot.start} type="button" className="slot" disabled={!slot.free} aria-pressed={chosen.includes(slot.start)} aria-label={`${formatMinute(slot.start)}, ${slot.free ? rupees(slot.pricePaise) : "not available"}`} onClick={() => setChosen(toggleSlot(chosen, slot.start, length))}>
                            <strong className="nums">{formatMinute(slot.start)}</strong><span className="nums">{slot.free ? rupees(slot.pricePaise) : "Booked"}</span>
                          </button>
                        ))}
                      </div>
                    </section>
                  ))}
                  <p className="hint">Each slot is {length} minutes. Tap slots next to each other to book longer.</p>
                </div>
              </Card>
            )}
          </>
        )}
      </main>
      {start !== undefined && !asking && (
        <div className="bookbar"><div className="row"><div className="grow"><p className="strong nums">{formatMinute(start)} – {formatMinute(end)}</p><p className="muted small nums">{rupees(total)} · {place}</p></div><Button look="primary" onClick={() => { setError(null); setAsking(true); }}>Continue</Button></div></div>
      )}
      {asking && start !== undefined && (
        <Sheet title="Request this slot" onClose={() => setAsking(false)} footer={<Button type="submit" form="request-form" look="primary" block busy={busy} disabled={Boolean(turnstileSiteKey) && !human}>Request slot</Button>}>
          <form id="request-form" className="stack" onSubmit={send}>
            <dl className="facts">
              <dt>Place</dt><dd>{place}</dd>
              <dt>Date</dt><dd>{formatDate(date, { weekday: "long", day: "numeric", month: "long" })}</dd>
              <dt>Time</dt><dd>{formatMinute(start)} – {formatMinute(end)}{end > DAY_MINUTES && " (late night)"}</dd>
              <dt>Price</dt><dd>{rupees(total)}</dd>
            </dl>
            <Field label="Your name"><input className="input" required minLength={2} maxLength={60} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></Field>
            <Field label="Mobile number" hint="Only this venue sees it."><input className="input" type="tel" inputMode="numeric" required autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></Field>
            <Turnstile onToken={setHuman} />
            {error && <Notice tone="bad">{error}</Notice>}
            <p className="hint">You pay the venue directly. The slot is yours once the venue confirms.</p>
          </form>
        </Sheet>
      )}
    </div>
  );
}
