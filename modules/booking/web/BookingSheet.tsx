import { useState, type FormEvent } from "react";
import { Button, Chips, ErrorCard, Field, LoadingCard, Notice, Sheet, useToast } from "../../../packages/ui/src/index.tsx";
import { api, useAction, useApi } from "../../../packages/core/web/api.ts";
import { useShop } from "../../../packages/core/web/context.tsx";
import { displayPhone, rupees } from "../../../packages/core/shared/format.ts";
import { formatDate, formatMinute, toBusinessMinute } from "../../../packages/core/shared/time.ts";
import type { PaymentMethod } from "../../../packages/core/shared/types.ts";
import { duePaise } from "../shared/rules.ts";
import type { BookingDetail, Setup } from "../shared/types.ts";
import { METHODS, toPaise } from "./BookingForm.tsx";
import { BookingBadge, ContactButtons, timeOptions, timeRange } from "./shared.tsx";

type Panel = "none" | "pay" | "refund" | "move" | "cancel";
const ENTRY_LABEL = { payment: "Received", refund: "Refunded", reversal: "Corrected" } as const;

function MoneyForm({ booking, kind, onDone, run, busy }: { booking: BookingDetail; kind: "payment" | "refund"; onDone: (booking: BookingDetail, message: string) => void; run: ReturnType<typeof useAction>["run"]; busy: boolean }) {
  const { api: shopApi } = useShop();
  const due = duePaise(booking.status, booking.pricePaise, booking.paidPaise);
  const max = kind === "payment" ? due : booking.paidPaise;
  const suggested = kind === "refund" && due < 0 ? -due : max;
  const [amount, setAmount] = useState(String(suggested / 100));
  const [method, setMethod] = useState<PaymentMethod>("upi");
  const [id] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => onDone(await api<BookingDetail>(`${shopApi}/booking/bookings/${booking.id}/payments`, "POST", { id, kind, amountPaise: toPaise(amount), method }), kind === "payment" ? "Payment saved" : "Refund saved"), setError);
  };
  return (
    <form className="stack" onSubmit={submit}>
      <Field label={kind === "payment" ? "Amount received (₹)" : "Amount given back (₹)"}><input className="input" type="number" inputMode="decimal" min="1" max={max / 100} step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
      <Chips label="Paid by" options={METHODS} value={method} onChange={setMethod} />
      {error && <Notice tone="bad">{error}</Notice>}
      <Button type="submit" look="primary" block busy={busy}>{kind === "payment" ? "Save payment" : "Save refund"}</Button>
    </form>
  );
}

function MoveForm({ booking, setup, onDone, run, busy }: { booking: BookingDetail; setup: Setup; onDone: (booking: BookingDetail, message: string) => void; run: ReturnType<typeof useAction>["run"]; busy: boolean }) {
  const { api: shopApi, account } = useShop();
  const [date, setDate] = useState(booking.businessDate);
  const [resourceId, setResourceId] = useState(booking.resourceId);
  const [start, setStart] = useState(toBusinessMinute(booking.startAt, booking.businessDate, account.shop.timezone));
  const [error, setError] = useState<string | null>(null);
  const length = (booking.endAt - booking.startAt) / 60_000;
  const times = timeOptions(setup, date);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => onDone(await api<BookingDetail>(`${shopApi}/booking/bookings/${booking.id}/move`, "POST", { version: booking.version, resourceId, date, start, end: start + length }), "Booking moved"), setError);
  };
  return (
    <form className="stack" onSubmit={submit}>
      <Chips label="Place" options={setup.resources.filter((item) => item.active).map((item) => ({ value: item.id, label: item.name }))} value={resourceId} onChange={setResourceId} />
      <div className="form-row">
        <Field label="New date"><input className="input" type="date" required value={date} onChange={(event) => event.target.value && setDate(event.target.value)} /></Field>
        <Field label="New time">
          <select className="input" value={start} onChange={(event) => setStart(Number(event.target.value))}>
            {!times.some((time) => time.value === start) && <option value={start}>{formatMinute(start)}</option>}
            {times.map((time) => <option key={time.value} value={time.value}>{time.label}</option>)}
          </select>
        </Field>
      </div>
      <p className="hint">The price is worked out again for the new time.</p>
      {error && <Notice tone="bad">{error}</Notice>}
      <Button type="submit" look="primary" block busy={busy}>Move booking</Button>
    </form>
  );
}

export function BookingSheet({ id, setup, onClose, onChanged }: { id: string; setup: Setup; onClose: () => void; onChanged: () => void }) {
  const { api: shopApi, account, allowed } = useShop();
  const toast = useToast();
  const loaded = useApi<BookingDetail>(`${shopApi}/booking/bookings/${id}`);
  const [updated, setUpdated] = useState<BookingDetail | null>(null);
  const [panel, setPanel] = useState<Panel>("none");
  const [undoing, setUndoing] = useState<string | null>(null);
  const { busy, run } = useAction();
  const booking = updated ?? loaded.data;

  if (!booking) return <Sheet title="Booking" onClose={onClose}>{loaded.error ? <ErrorCard message={loaded.error} onRetry={loaded.reload} /> : <LoadingCard />}</Sheet>;

  const { timezone, name: venue } = account.shop;
  const done = (next: BookingDetail, message: string) => { setUpdated(next); setPanel("none"); toast(message); onChanged(); };
  const failed = (message: string) => { toast(message, "bad"); setUpdated(null); void loaded.reload(); onChanged(); };
  const act = (action: "confirm" | "cancel" | "no-show", message: string) =>
    run(async () => done(await api<BookingDetail>(`${shopApi}/booking/bookings/${booking.id}/${action}`, "POST", { version: booking.version }), message), failed);
  const cancelSeries = () => run(async () => {
    await api(`${shopApi}/booking/series/${booking.seriesId}/cancel`, "POST");
    toast("All upcoming dates cancelled");
    onChanged();
    onClose();
  }, failed);
  const undo = (paymentId: string) => run(async () => done(await api<BookingDetail>(`${shopApi}/booking/bookings/${booking.id}/payments/${paymentId}/reverse`, "POST", { id: crypto.randomUUID() }), "Entry corrected"), failed);

  const due = duePaise(booking.status, booking.pricePaise, booking.paidPaise);
  const isBlock = booking.kind === "block";
  const waiting = booking.status === "held" || booking.status === "expired";
  const confirmed = booking.status === "confirmed";
  const when = `${formatDate(booking.businessDate)}, ${timeRange(booking, timezone)}`;
  const message = waiting
    ? `Hi ${booking.name}, this is ${venue}. You asked for ${booking.resourceName} on ${when}.`
    : booking.status === "cancelled"
      ? `Hi ${booking.name}, your booking at ${venue} for ${booking.resourceName} on ${when} is cancelled.`
      : `Hi ${booking.name}, your booking at ${venue} is confirmed.\n${booking.resourceName}\n${when}\nTotal ${rupees(booking.pricePaise)}${due > 0 ? `, ${rupees(due)} to pay` : ", fully paid"}.`;
  const reversed = new Set(booking.payments.map((entry) => entry.reversesId));

  return (
    <Sheet title={isBlock ? "Blocked time" : booking.name} onClose={onClose}>
      <div className="stack">
        <dl className="facts">
          <dt>Status</dt><dd><BookingBadge booking={booking} /></dd>
          <dt>Place</dt><dd>{booking.resourceName}</dd>
          <dt>Date</dt><dd>{formatDate(booking.businessDate, { weekday: "long", day: "numeric", month: "long" })}</dd>
          <dt>Time</dt><dd>{timeRange(booking, timezone)}</dd>
          {!isBlock && <><dt>Mobile</dt><dd>{displayPhone(booking.phone)}</dd></>}
          {booking.seriesId && <><dt>Repeats</dt><dd>Every week</dd></>}
          {booking.note && <><dt>Note</dt><dd>{booking.note}</dd></>}
        </dl>
        {!isBlock && (
          <div className="total"><span>{waiting ? "Price" : due > 0 ? `Received ${rupees(booking.paidPaise)} of ${rupees(booking.pricePaise)}` : due < 0 ? "To refund" : "Received"}</span><strong className="nums">{waiting ? rupees(booking.pricePaise) : due > 0 ? `${rupees(due)} due` : due < 0 ? rupees(-due) : rupees(booking.paidPaise)}</strong></div>
        )}
        {!isBlock && <ContactButtons phone={booking.phone} message={message} />}

        {booking.status === "expired" && <Notice tone="warn">The hold has ended, so others can take this slot. You can still confirm it if it's free.</Notice>}
        {waiting && <Button look="primary" block busy={busy} onClick={() => void act("confirm", "Booking confirmed")}>Confirm booking</Button>}

        {panel === "none" && (
          <div className="stack">
            {confirmed && !isBlock && due > 0 && allowed("payments.take") && <Button look="primary" block onClick={() => setPanel("pay")}>Take payment</Button>}
            <div className="chips">
              {confirmed && <Button onClick={() => setPanel("move")}>Move</Button>}
              {booking.paidPaise > 0 && allowed("payments.correct") && <Button onClick={() => setPanel("refund")}>Refund</Button>}
              {confirmed && !isBlock && booking.startAt < Date.now() && <Button busy={busy} onClick={() => void act("no-show", "Marked as no-show")}>Didn't come</Button>}
              {(confirmed || waiting) && <Button look="danger" onClick={() => setPanel("cancel")}>{isBlock ? "Unblock" : waiting ? "Decline" : "Cancel booking"}</Button>}
            </div>
          </div>
        )}
        {panel === "pay" && <MoneyForm booking={booking} kind="payment" onDone={done} run={run} busy={busy} />}
        {panel === "refund" && <MoneyForm booking={booking} kind="refund" onDone={done} run={run} busy={busy} />}
        {panel === "move" && <MoveForm booking={booking} setup={setup} onDone={done} run={run} busy={busy} />}
        {panel === "cancel" && (
          <div className="stack">
            <Notice tone="warn">{booking.paidPaise > 0 ? `This frees the slot. ${rupees(booking.paidPaise)} was received, so record a refund if you give it back.` : "This frees the slot for others."}</Notice>
            <Button look="danger" block busy={busy} onClick={() => void act("cancel", isBlock ? "Time unblocked" : "Booking cancelled")}>{isBlock ? "Yes, unblock" : "Yes, this date only"}</Button>
            {booking.seriesId && confirmed && <Button look="danger" block busy={busy} onClick={() => void cancelSeries()}>Cancel all upcoming dates</Button>}
          </div>
        )}
        {panel !== "none" && <Button block onClick={() => setPanel("none")}>Back</Button>}

        {booking.payments.length > 0 && (
          <div className="card">
            <header className="card__head"><h2>Payments</h2></header>
            <ul className="list">
              {booking.payments.map((entry) => (
                <li key={entry.id} className="list__item">
                  <div className="grow"><p className="strong">{ENTRY_LABEL[entry.kind]} · {METHODS.find((item) => item.value === entry.method)?.label}</p><p className="muted small">{entry.createdBy}</p></div>
                  <span className="strong nums">{rupees(entry.effectPaise)}</span>
                  {allowed("payments.correct") && entry.kind !== "reversal" && !reversed.has(entry.id) && <Button look={undoing === entry.id ? "danger" : undefined} disabled={busy} onClick={() => (undoing === entry.id ? void undo(entry.id) : setUndoing(entry.id))}>{undoing === entry.id ? "Yes, undo" : "Undo"}</Button>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Sheet>
  );
}
