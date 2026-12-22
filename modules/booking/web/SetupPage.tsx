import { useState, type FormEvent } from "react";
import { PiPencilSimpleBold, PiPlusBold, PiTrashBold } from "react-icons/pi";
import { Badge, Button, Card, Chips, ErrorCard, Field, IconButton, LoadingCard, Notice, PageTitle, Sheet, useToast } from "../../../packages/ui/src/index.tsx";
import { api, useAction } from "../../../packages/core/web/api.ts";
import { useBrand, useShop } from "../../../packages/core/web/context.tsx";
import { VenueDetailsCard } from "../../../packages/core/web/pages.tsx";
import { rupees } from "../../../packages/core/shared/format.ts";
import { DAY_MINUTES, formatMinute } from "../../../packages/core/shared/time.ts";
import type { DayHours, PriceRule } from "../shared/rules.ts";
import type { Resource, Setup } from "../shared/types.ts";
import { toPaise } from "./BookingForm.tsx";
import { useSetup, WEEKDAYS } from "./shared.tsx";

const HALF_HOURS = Array.from({ length: 48 }, (_, index) => index * 30);
const SLOT_CHOICES = [30, 60, 90, 120].map((value) => ({ value, label: `${value} min` }));
const DAY_SETS = [{ value: "all", label: "Every day", days: [0, 1, 2, 3, 4, 5, 6] }, { value: "week", label: "Mon–Fri", days: [1, 2, 3, 4, 5] }, { value: "weekend", label: "Sat–Sun", days: [0, 6] }];
type Reload = () => Promise<void>;

const TimeSelect = ({ label, value, onChange }: { label: string; value: number; onChange: (minute: number) => void }) => (
  <select className="input" aria-label={label} value={value % DAY_MINUTES} onChange={(event) => onChange(Number(event.target.value))}>{HALF_HOURS.map((minute) => <option key={minute} value={minute}>{formatMinute(minute)}</option>)}</select>
);
/** An end at or before the start means the next day. */
const endAfter = (start: number, end: number) => (end <= start ? end + DAY_MINUTES : end);

function ResourceSheet({ resource, onClose, onDone }: { resource: Resource | null; onClose: () => void; onDone: Reload }) {
  const brand = useBrand();
  const { api: shopApi } = useShop();
  const toast = useToast();
  const { busy, run } = useAction();
  const [name, setName] = useState(resource?.name ?? "");
  const [rate, setRate] = useState(resource ? String(resource.ratePaise / 100) : "");
  const [active, setActive] = useState(resource?.active ?? true);
  const [split, setSplit] = useState(false);
  const [halfRate, setHalfRate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (resource) await api(`${shopApi}/booking/resources/${resource.id}`, "PATCH", { name, ratePaise: toPaise(rate), active });
      else await api(`${shopApi}/booking/resources`, "POST", { name, ratePaise: toPaise(rate), halves: split ? { names: [`${name} – Half A`.slice(0, 40), `${name} – Half B`.slice(0, 40)], ratePaise: toPaise(halfRate) } : null });
      await onDone();
      toast("Saved");
      onClose();
    }, setError);
  };
  return (
    <Sheet title={resource ? `Edit ${brand.place.one.toLowerCase()}` : `Add ${brand.place.one.toLowerCase()}`} onClose={onClose} footer={<Button type="submit" form="resource-form" look="primary" block busy={busy}>Save</Button>}>
      <form id="resource-form" className="stack" onSubmit={save}>
        <Field label="Name"><input className="input" required maxLength={40} placeholder={brand.place.example} value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label="Price per hour (₹)"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" required value={rate} onChange={(event) => setRate(event.target.value)} /></Field>
        {!resource && brand.canSplit && (
          <>
            <label className="check"><input type="checkbox" checked={split} onChange={(event) => setSplit(event.target.checked)} /> Can also be booked as two halves</label>
            {split && <Field label="Price per hour for one half (₹)" hint="Booking the full ground blocks both halves, and booking a half blocks the full ground."><input className="input" type="number" inputMode="decimal" min="0" step="0.01" required value={halfRate} onChange={(event) => setHalfRate(event.target.value)} /></Field>}
          </>
        )}
        {resource && <label className="check"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> Open for new bookings</label>}
        {error && <Notice tone="bad">{error}</Notice>}
      </form>
    </Sheet>
  );
}

function TimingsCard({ setup, onDone }: { setup: Setup; onDone: Reload }) {
  const { api: shopApi } = useShop();
  const toast = useToast();
  const { busy, run } = useAction();
  const [hours, setHours] = useState<DayHours[]>(setup.hours);
  const [slotMinutes, setSlotMinutes] = useState(setup.slotMinutes);
  const [holdMinutes, setHoldMinutes] = useState(setup.holdMinutes);
  const [daysAhead, setDaysAhead] = useState(setup.daysAhead);
  const [publicEnabled, setPublicEnabled] = useState(setup.publicEnabled);
  const first = hours[1];
  const [sameEveryDay, setSameEveryDay] = useState(() => setup.hours.every((day) => JSON.stringify(day) === JSON.stringify(setup.hours[1])));
  const setDay = (index: number, change: Partial<DayHours>) => setHours(hours.map((day, position) => {
    if (position !== index && !sameEveryDay) return day;
    const next = { ...day, ...change };
    return { ...next, close: endAfter(next.open, next.close % DAY_MINUTES) };
  }));
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => { await api(`${shopApi}/booking/settings`, "PUT", { hours, slotMinutes, holdMinutes, daysAhead, publicEnabled }); await onDone(); toast("Saved"); }, (message) => toast(message, "bad"));
  };
  return (
    <Card title="Timings and online requests">
      <form className="stack" onSubmit={save}>
        <label className="check"><input type="checkbox" checked={sameEveryDay} onChange={(event) => { setSameEveryDay(event.target.checked); if (event.target.checked && first) setHours(hours.map(() => ({ ...first, closed: false }))); }} /> Same timings every day</label>
        {sameEveryDay && first ? (
          <div className="form-row"><Field label="Opens"><TimeSelect label="Opens" value={first.open} onChange={(open) => setDay(1, { open })} /></Field><Field label="Closes"><TimeSelect label="Closes" value={first.close} onChange={(close) => setDay(1, { close })} /></Field></div>
        ) : <div>
          {[1, 2, 3, 4, 5, 6, 0].map((index) => {
            const day = hours[index];
            if (!day) return null;
            return (
              <div key={index} className="hours">
                <label className="check"><input type="checkbox" checked={!day.closed} onChange={(event) => setDay(index, { closed: !event.target.checked })} /> {WEEKDAYS[index]}{day.closed && <Badge>Closed</Badge>}</label>
                {!day.closed && <><TimeSelect label={`${WEEKDAYS[index]} opens`} value={day.open} onChange={(open) => setDay(index, { open })} /><TimeSelect label={`${WEEKDAYS[index]} closes`} value={day.close} onChange={(close) => setDay(index, { close })} /></>}
              </div>
            );
          })}
        </div>}
        <div className="stack stack--tight"><span className="label">Slot length</span><Chips label="Slot length" options={SLOT_CHOICES} value={slotMinutes} onChange={setSlotMinutes} /></div>
        <label className="check"><input type="checkbox" checked={publicEnabled} onChange={(event) => setPublicEnabled(event.target.checked)} /> Let players request slots from your link</label>
        {publicEnabled && (
          <div className="form-row">
            <Field label="Hold a request for (minutes)" hint="The slot opens again if you don't confirm in time."><input className="input" type="number" min="5" max="240" required value={holdMinutes} onChange={(event) => setHoldMinutes(Number(event.target.value))} /></Field>
            <Field label="Show slots for the next (days)"><input className="input" type="number" min="1" max="60" required value={daysAhead} onChange={(event) => setDaysAhead(Number(event.target.value))} /></Field>
          </div>
        )}
        <Button type="submit" look="primary" busy={busy}>Save timings</Button>
      </form>
    </Card>
  );
}

function RuleSheet({ setup, onClose, onSave, busy }: { setup: Setup; onClose: () => void; onSave: (rule: PriceRule) => void; busy: boolean }) {
  const [label, setLabel] = useState("");
  const [days, setDays] = useState("all");
  const [resourceId, setResourceId] = useState("");
  const [start, setStart] = useState(18 * 60);
  const [end, setEnd] = useState(22 * 60);
  const [rate, setRate] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({ label, resourceId: resourceId || null, weekdays: DAY_SETS.find((item) => item.value === days)?.days ?? [], start, end: endAfter(start, end), ratePaise: toPaise(rate) });
  };
  return (
    <Sheet title="Special price" onClose={onClose} footer={<Button type="submit" form="rule-form" look="primary" block busy={busy}>Save price</Button>}>
      <form id="rule-form" className="stack" onSubmit={submit}>
        <Field label="Name"><input className="input" required maxLength={30} placeholder="Evening peak" value={label} onChange={(event) => setLabel(event.target.value)} /></Field>
        <Chips label="Days" options={DAY_SETS} value={days} onChange={setDays} />
        <div className="form-row"><Field label="From"><TimeSelect label="From" value={start} onChange={setStart} /></Field><Field label="To"><TimeSelect label="To" value={end} onChange={setEnd} /></Field></div>
        <Field label="Applies to"><select className="input" value={resourceId} onChange={(event) => setResourceId(event.target.value)}><option value="">Everything</option>{setup.resources.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="Price per hour (₹)"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" required value={rate} onChange={(event) => setRate(event.target.value)} /></Field>
      </form>
    </Sheet>
  );
}

function PricesCard({ setup, onDone }: { setup: Setup; onDone: Reload }) {
  const { api: shopApi } = useShop();
  const toast = useToast();
  const { busy, run } = useAction();
  const [adding, setAdding] = useState(false);
  const save = (rules: PriceRule[]) => run(async () => { await api(`${shopApi}/booking/price-rules`, "PUT", { rules }); await onDone(); setAdding(false); toast("Saved"); }, (message) => toast(message, "bad"));
  const daysLabel = (rule: PriceRule) => DAY_SETS.find((set) => set.days.length === rule.weekdays.length && set.days.every((day) => rule.weekdays.includes(day)))?.label ?? rule.weekdays.map((day) => WEEKDAYS[day]?.slice(0, 3)).join(", ");
  return (
    <Card flush={setup.priceRules.length > 0} title="Special prices" action={<Button onClick={() => setAdding(true)}><PiPlusBold /> Add</Button>}>
      {setup.priceRules.length === 0 ? <p className="muted">Charge more in the evening or on weekends. Other times use the normal price.</p> : (
        <ul className="list">{setup.priceRules.map((rule, index) => (
          <li key={index} className="list__item">
            <div className="grow"><p className="strong">{rule.label} · {rupees(rule.ratePaise)}/hr</p><p className="muted small">{daysLabel(rule)}, {formatMinute(rule.start)} – {formatMinute(rule.end)}{rule.resourceId && `, ${setup.resources.find((item) => item.id === rule.resourceId)?.name ?? ""}`}</p></div>
            <IconButton label="Remove special price" disabled={busy} onClick={() => void save(setup.priceRules.filter((_, position) => position !== index))}><PiTrashBold /></IconButton>
          </li>
        ))}</ul>
      )}
      {adding && <RuleSheet setup={setup} busy={busy} onClose={() => setAdding(false)} onSave={(rule) => void save([rule, ...setup.priceRules])} />}
    </Card>
  );
}

export function SetupPage() {
  const brand = useBrand();
  const setup = useSetup();
  const [editing, setEditing] = useState<Resource | "new" | null>(null);
  if (!setup.data) return <div className="page"><PageTitle title="Venue setup" />{setup.error ? <ErrorCard message={setup.error} onRetry={setup.reload} /> : <LoadingCard lines={6} />}</div>;
  const { resources } = setup.data;
  return (
    <div className="page">
      <PageTitle title="Venue setup" />
      <Card flush={resources.length > 0} title={brand.place.many} action={<Button look={resources.length ? undefined : "primary"} onClick={() => setEditing("new")}><PiPlusBold /> Add</Button>}>
        {resources.length === 0 ? <p className="muted">Add each {brand.place.one.toLowerCase()} people can book, with its price per hour.</p> : (
          <ul className="list">{resources.map((resource) => (
            <li key={resource.id} className="list__item"><div className="grow"><p className="strong">{resource.name}</p><p className="muted small">{rupees(resource.ratePaise)} per hour</p></div>{!resource.active && <Badge>Off</Badge>}<IconButton label="Edit" onClick={() => setEditing(resource)}><PiPencilSimpleBold /></IconButton></li>
          ))}</ul>
        )}
      </Card>
      <TimingsCard setup={setup.data} onDone={setup.reload} />
      <PricesCard setup={setup.data} onDone={setup.reload} />
      <VenueDetailsCard />
      {editing && <ResourceSheet resource={editing === "new" ? null : editing} onClose={() => setEditing(null)} onDone={setup.reload} />}
    </div>
  );
}
