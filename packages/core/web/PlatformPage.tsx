/* For the people who run the SaaS: add venues, record plan payments, pause. */
import { useState, type FormEvent } from "react";
import { PiPlusBold, PiStorefrontDuotone } from "react-icons/pi";
import { Button, Card, Chips, EmptyState, ErrorCard, Field, LoadingCard, Notice, PageTitle, Sheet, useToast } from "../../ui/src/index.tsx";
import { displayPhone } from "../shared/format.ts";
import type { PlatformShop } from "../shared/types.ts";
import { api, useAction, useApi } from "./api.ts";
import { formatDay, StatusBadge } from "./pages.tsx";

const TRIAL_DAYS = 14;
const MONTH_CHOICES = [1, 3, 6, 12];
const toSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

function NewVenue({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }) {
  const [form, setForm] = useState({ name: "", slug: "", phone: "", ownerEmail: "" });
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useAction();
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => { await api("/platform/shops", "POST", { ...form, trialDays: TRIAL_DAYS }); await onDone(); onClose(); }, setError);
  };
  return (
    <Sheet title="New venue" onClose={onClose} footer={<Button type="submit" form="new-venue" look="primary" block busy={busy}>Create with {TRIAL_DAYS}-day trial</Button>}>
      <form id="new-venue" className="stack" onSubmit={save}>
        {error && <Notice tone="bad">{error}</Notice>}
        <Field label="Venue name"><input className="input" required minLength={2} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value, slug: toSlug(event.target.value) })} /></Field>
        <Field label="Link name" hint={`Players open ${location.host}/v/${form.slug || "venue-name"}`}><input className="input" required minLength={3} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={form.slug} onChange={(event) => setForm({ ...form, slug: event.target.value.toLowerCase() })} /></Field>
        <Field label="Owner's Gmail"><input className="input" type="email" required value={form.ownerEmail} onChange={(event) => setForm({ ...form, ownerEmail: event.target.value })} /></Field>
        <Field label="WhatsApp number"><input className="input" type="tel" required value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field>
      </form>
    </Sheet>
  );
}

function ManageVenue({ shop, onClose, onDone }: { shop: PlatformShop; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const { busy, run } = useAction();
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState("");
  const [paymentId] = useState(() => crypto.randomUUID());
  const finish = async (message: string) => { toast(message); await onDone(); onClose(); };
  const fail = (message: string) => toast(message, "bad");
  const pay = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => { await api(`/platform/shops/${shop.id}/payments`, "POST", { id: paymentId, months, amountPaise: Math.round(Number(amount) * 100) }); await finish("Plan extended"); }, fail);
  };
  const suspended = shop.status === "suspended";
  return (
    <Sheet title={shop.name} onClose={onClose}>
      <div className="stack">
        <div className="row row--between"><span className="muted">Paid until {formatDay(shop.paidUntil)}</span><StatusBadge status={shop.status} /></div>
        <p className="small wrap-text">{shop.ownerEmail}<br />{displayPhone(shop.phone)}<br />/v/{shop.slug}</p>
        <form className="stack" onSubmit={pay}>
          <p className="label">Record a plan payment</p>
          <Chips label="Months" options={MONTH_CHOICES.map((value) => ({ value, label: value === 1 ? "1 month" : `${value} months` }))} value={months} onChange={setMonths} />
          <Field label="Amount received (₹)"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
          <Button type="submit" look="primary" busy={busy}>Extend plan</Button>
        </form>
        <Button look={suspended ? undefined : "danger"} busy={busy} onClick={() => void run(async () => { await api(`/platform/shops/${shop.id}/suspend`, "POST", { suspended: !suspended }); await finish(suspended ? "Venue resumed" : "Venue paused"); }, fail)}>
          {suspended ? "Resume venue" : "Pause venue"}
        </Button>
      </div>
    </Sheet>
  );
}

export function PlatformPage() {
  const shops = useApi<PlatformShop[]>("/platform/shops");
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<PlatformShop | null>(null);
  const add = <Button look="primary" onClick={() => setAdding(true)}><PiPlusBold /> New venue</Button>;
  return (
    <div className="page">
      <PageTitle title="All venues">{add}</PageTitle>
      {shops.error ? <ErrorCard message={shops.error} onRetry={shops.reload} /> : !shops.data ? <LoadingCard /> : shops.data.length === 0 ? (
        <Card><EmptyState icon={<PiStorefrontDuotone />} title="No venues yet" text="Add a venue and its owner can sign in with their Gmail." /></Card>
      ) : (
        <Card flush title={`${shops.data.length} ${shops.data.length === 1 ? "venue" : "venues"}, soonest to end first`}>
          <ul className="list">
            {shops.data.map((shop) => (
              <li key={shop.id}><button type="button" className="list__item" onClick={() => setOpen(shop)}><span className="grow"><span className="strong">{shop.name}</span><br /><span className="muted small">Until {formatDay(shop.paidUntil)}</span></span><StatusBadge status={shop.status} /></button></li>
            ))}
          </ul>
        </Card>
      )}
      {adding && <NewVenue onClose={() => setAdding(false)} onDone={shops.reload} />}
      {open && <ManageVenue shop={open} onClose={() => setOpen(null)} onDone={shops.reload} />}
    </div>
  );
}
