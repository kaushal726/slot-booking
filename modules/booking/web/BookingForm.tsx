import { useMemo, useState, type FormEvent } from "react";
import { Button, Chips, Field, Notice, Sheet, useToast } from "../../../packages/ui/src/index.tsx";
import { api, useAction } from "../../../packages/core/web/api.ts";
import { useShop } from "../../../packages/core/web/context.tsx";
import { rupees } from "../../../packages/core/shared/format.ts";
import { addDays, formatDate, formatMinute, toBusinessMinute, weekdayOf } from "../../../packages/core/shared/time.ts";
import type { PaymentMethod } from "../../../packages/core/shared/types.ts";
import { latestEnd, quote } from "../shared/rules.ts";
import type { BookingDetail, SeriesPreview, Setup } from "../shared/types.ts";
import { durationLabel, timeOptions, WEEKDAYS } from "./shared.tsx";

type Kind = "booking" | "regular" | "block";
const KINDS: { value: Kind; label: string }[] = [{ value: "booking", label: "One time" }, { value: "regular", label: "Every week" }, { value: "block", label: "Block time" }];
const DURATIONS = [30, 60, 90, 120, 180, 240];
const WEEK_CHOICES = [4, 8, 12];
export const METHODS: { value: PaymentMethod; label: string }[] = [{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "card", label: "Card" }];
export const toPaise = (rupeesText: string) => Math.round(Number(rupeesText) * 100);

export interface FormStart { date: string; resourceId?: string; start?: number }

export function BookingForm({ setup, today, initial, onClose, onSaved }: { setup: Setup; today: string; initial: FormStart; onClose: () => void; onSaved: (message: string) => Promise<void> }) {
  const { api: shopApi, account, allowed } = useShop();
  const toast = useToast();
  const { busy, run } = useAction();
  const resources = setup.resources.filter((resource) => resource.active);
  // Fixed for this form, so tapping Save again after a dropped connection can't book or charge twice.
  const [ids] = useState(() => ({ booking: crypto.randomUUID(), payment: crypto.randomUUID() }));
  const [kind, setKind] = useState<Kind>("booking");
  const [date, setDate] = useState(initial.date);
  const [resourceId, setResourceId] = useState(initial.resourceId ?? resources[0]?.id ?? "");
  const [start, setStart] = useState(() => {
    const options = timeOptions(setup, initial.date);
    const now = toBusinessMinute(Date.now(), initial.date, account.shop.timezone);
    return initial.start ?? options.find((option) => option.value >= now)?.value ?? options[0]?.value ?? 0;
  });
  const [duration, setDuration] = useState<number>(setup.slotMinutes);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [advance, setAdvance] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("upi");
  const [weekdays, setWeekdays] = useState<number[]>([weekdayOf(initial.date)]);
  const [weeks, setWeeks] = useState(4);
  const [preview, setPreview] = useState<SeriesPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const times = timeOptions(setup, date);
  const end = start + duration;
  const resource = resources.find((item) => item.id === resourceId);
  const price = useMemo(() => (resource ? quote({ date, start, end, resourceId, ratePaise: resource.ratePaise, rules: setup.priceRules }) : null), [resource, date, start, end, resourceId, setup.priceRules]);
  const finalPaise = customPrice === "" ? (price?.totalPaise ?? 0) : toPaise(customPrice);
  const slot = { resourceId, date, start, end };
  /** Any change to the slot makes the checked dates out of date. */
  const change = <T,>(set: (value: T) => void) => (value: T) => { set(value); setPreview(null); setError(null); };
  const freeDates = preview?.dates.filter((item) => item.free) ?? [];
  const busyDates = preview?.dates.filter((item) => !item.free) ?? [];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    void run(async () => {
      if (kind === "block") {
        await api(`${shopApi}/booking/blocks`, "POST", { id: ids.booking, ...slot, note });
        await onSaved("Time blocked");
      } else if (kind === "regular" && !preview) {
        setPreview(await api<SeriesPreview>(`${shopApi}/booking/series/preview`, "POST", { ...slot, weekdays, weeks }));
      } else if (kind === "regular") {
        await api(`${shopApi}/booking/series`, "POST", { id: ids.booking, ...slot, weekdays, weeks, name, phone, note, skipDates: busyDates.map((item) => item.date) });
        await onSaved(`${freeDates.length} dates booked`);
      } else {
        const saved = await api<BookingDetail>(`${shopApi}/booking/bookings`, "POST", { id: ids.booking, ...slot, name, phone, note, ...(customPrice === "" ? {} : { pricePaise: finalPaise }) });
        if (toPaise(advance) > 0) {
          try {
            await api(`${shopApi}/booking/bookings/${saved.id}/payments`, "POST", { id: ids.payment, kind: "payment", amountPaise: toPaise(advance), method });
          } catch {
            toast("Booking saved, but the payment wasn't. Open the booking to add it.", "bad");
            return onSaved("");
          }
        }
        await onSaved("Booking saved");
      }
    }, setError);
  };

  const label = kind === "block" ? "Block this time" : kind === "regular" ? (preview ? `Book ${freeDates.length} dates` : "Check dates") : `Save booking · ${rupees(finalPaise)}`;
  const tooLong = end > latestEnd(setup.hours, date);

  return (
    <Sheet title="New booking" onClose={onClose} footer={<Button type="submit" form="booking-form" look="primary" block busy={busy} disabled={times.length === 0 || tooLong || (preview !== null && freeDates.length === 0)}>{label}</Button>}>
      <form id="booking-form" className="stack" onSubmit={submit}>
        <Chips label="Type" options={KINDS} value={kind} onChange={change(setKind)} />
        {resources.length > 1 && <Chips label="Place" options={resources.map((item) => ({ value: item.id, label: item.name }))} value={resourceId} onChange={change(setResourceId)} />}
        <div className="form-row">
          <Field label={kind === "regular" ? "Starting from" : "Date"}><input className="input" type="date" required min={addDays(today, -1)} max={addDays(today, 180)} value={date} onChange={(event) => event.target.value && change(setDate)(event.target.value)} /></Field>
          <Field label="Start time">
            <select className="input" value={start} onChange={(event) => change(setStart)(Number(event.target.value))}>
              {!times.some((time) => time.value === start) && <option value={start}>{formatMinute(start)}</option>}
              {times.map((time) => <option key={time.value} value={time.value}>{time.label}</option>)}
            </select>
          </Field>
        </div>
        {times.length === 0 && <Notice tone="warn">The venue is closed on this day.</Notice>}
        <div className="stack stack--tight">
          <span className="label">How long</span>
          <Chips label="How long" scroll options={DURATIONS.map((value) => ({ value, label: durationLabel(value) }))} value={duration} onChange={change(setDuration)} />
          <span className="hint">{formatMinute(start)} to {formatMinute(end)}</span>
        </div>
        {times.length > 0 && tooLong && <Notice tone="warn">This runs past closing time.</Notice>}

        {kind === "regular" && (
          <>
            <div className="stack stack--tight">
              <span className="label">Repeat on</span>
              <div className="chips">{WEEKDAYS.map((day, index) => <button key={day} type="button" className="chip" aria-label={day} aria-pressed={weekdays.includes(index)} onClick={() => change(setWeekdays)(weekdays.includes(index) ? weekdays.filter((item) => item !== index) : [...weekdays, index])}>{day.slice(0, 3)}</button>)}</div>
            </div>
            <Chips label="For how many weeks" options={WEEK_CHOICES.map((value) => ({ value, label: `${value} weeks` }))} value={weeks} onChange={change(setWeeks)} />
          </>
        )}

        {kind !== "block" && (
          <div className="form-row">
            <Field label="Name"><input className="input" required minLength={2} maxLength={60} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} /></Field>
            <Field label="Mobile number"><input className="input" type="tel" inputMode="numeric" required autoComplete="off" value={phone} onChange={(event) => setPhone(event.target.value)} /></Field>
          </div>
        )}
        <Field label={kind === "block" ? "Reason (optional)" : "Note (optional)"}><input className="input" maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} /></Field>

        {kind === "booking" && (
          <>
            <div className="form-row">
              {allowed("price.override") && <Field label="Price (₹)"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" placeholder={String((price?.totalPaise ?? 0) / 100)} value={customPrice} onChange={(event) => setCustomPrice(event.target.value)} /></Field>}
              <Field label="Paid now (₹)"><input className="input" type="number" inputMode="decimal" min="0" max={finalPaise / 100} step="0.01" placeholder="0" value={advance} onChange={(event) => setAdvance(event.target.value)} /></Field>
            </div>
            {toPaise(advance) > 0 && <Chips label="Paid by" options={METHODS} value={method} onChange={setMethod} />}
          </>
        )}
        {(preview || error) && (
          <div className="stack" ref={(node) => node?.scrollIntoView({ block: "nearest" })}>
            {preview && (
              <Notice tone={freeDates.length ? "good" : "bad"}>
                {freeDates.length ? `${freeDates.length} dates are free, ${rupees(preview.pricePaise)} each.` : "None of these dates are free."}
                {busyDates.length > 0 && ` Not free, will be skipped: ${busyDates.map((item) => formatDate(item.date, { day: "numeric", month: "short" })).join(", ")}.`}
              </Notice>
            )}
            {error && <Notice tone="bad">{error}</Notice>}
          </div>
        )}
      </form>
    </Sheet>
  );
}
