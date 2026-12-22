/* The single dashboard for the people who run the SaaS: venues of every product, plan payments, pause. */
import { useState, type FormEvent } from "react";
import { PiPlusBold, PiStorefrontDuotone, PiWhatsappLogoBold } from "react-icons/pi";
import { Button, Card, Chips, EmptyState, ErrorCard, Field, LoadingCard, Notice, PageTitle, Sheet, useToast } from "../../../ui/src/index.tsx";
import { needsSetUp } from "../../shared/access.ts";
import { displayPhone, whatsappLink } from "../../shared/format.ts";
import { DAY_MS } from "../../shared/time.ts";
import type { PlatformShop, ProductInfo } from "../../shared/types.ts";
import { api, useAction, useApi } from "../api.ts";
import { useAdmin } from "./context.tsx";
import { LinkRow } from "./LinksPage.tsx";
import { formatDay, StatusBadge } from "../pages.tsx";

const TRIAL_DAYS = 14;
const ENDING_SOON_MS = 7 * DAY_MS;
const ALL = "all";
const MONTH_CHOICES = [1, 3, 6, 12];
const monthsLabel = (months: number) => (months === 1 ? "1 month" : `${months} months`);
const TRIAL = 0;
const PLAN_CHOICES = [{ value: TRIAL, label: `${TRIAL_DAYS}-day trial` }, ...MONTH_CHOICES.map((value) => ({ value, label: monthsLabel(value) }))];
const titleOf = (shop: PlatformShop) => shop.name || (shop.ownerEmail ?? "New venue");

const welcomeMessage = (shop: PlatformShop, site: string) =>
  `Hi, your account is ready.\n\n1. Open ${site}\n2. Sign in with ${shop.ownerEmail}\n3. Add your venue name, prices and timings`;

function NewAccount({ products, product, onClose, onCreated }: { products: ProductInfo[]; product: string; onClose: () => void; onCreated: (id: string) => Promise<void> }) {
  const [type, setType] = useState(product);
  const [ownerEmail, setOwnerEmail] = useState("");
  const [months, setMonths] = useState(TRIAL);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useAction();
  const save = (event: FormEvent) => {
    event.preventDefault();
    const plan = months === TRIAL ? { trialDays: TRIAL_DAYS } : { months, amountPaise: Math.round(Number(amount) * 100) };
    void run(async () => { const { id } = await api<{ id: string }>("/platform/shops", "POST", { product: type, ownerEmail, plan }); await onCreated(id); }, setError);
  };
  return (
    <Sheet title="New account" onClose={onClose} footer={<Button type="submit" form="new-account" look="primary" block busy={busy}>Create account</Button>}>
      <form id="new-account" className="stack" onSubmit={save}>
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="stack stack--tight"><span className="label">Type</span><Chips label="Type" options={products.map((item) => ({ value: item.id, label: item.name }))} value={type} onChange={setType} /></div>
        <Field label="Merchant's Gmail" hint="Only this Gmail can open the account. One Gmail works for one account."><input className="input" type="email" required value={ownerEmail} onChange={(event) => setOwnerEmail(event.target.value)} /></Field>
        <div className="stack stack--tight"><span className="label">Plan</span><Chips label="Plan" options={PLAN_CHOICES} value={months} onChange={setMonths} /></div>
        {months !== TRIAL && <Field label="Amount received (₹)"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>}
        <p className="hint">The merchant adds the venue name, prices and timings after signing in.</p>
      </form>
    </Sheet>
  );
}

function ManageVenue({ shop, product, onClose, onDone }: { shop: PlatformShop; product: ProductInfo; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const { can } = useAdmin();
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
  const waiting = needsSetUp(shop);
  const suspended = shop.status === "suspended";
  return (
    <Sheet title={titleOf(shop)} onClose={onClose}>
      <div className="stack">
        <div className="row row--between"><span className="muted">Paid until {formatDay(shop.paidUntil)}</span><StatusBadge status={shop.status} /></div>
        <p className="small wrap-text">{shop.ownerEmail}<br />{waiting ? "Waiting for the merchant to sign in and add the venue details." : displayPhone(shop.phone)}</p>
        {!waiting && <LinkRow label="This venue's own booking page" url={`${product.url}/v/${shop.slug}`} />}
        <a className="btn btn--whatsapp" href={whatsappLink(shop.phone || null, welcomeMessage(shop, product.url))} target="_blank" rel="noreferrer"><PiWhatsappLogoBold /> Send sign-in steps</a>
        {can("plans.record") && <form className="stack" onSubmit={pay}>
          <p className="label">Record a plan payment</p>
          <Chips label="Months" options={MONTH_CHOICES.map((value) => ({ value, label: monthsLabel(value) }))} value={months} onChange={setMonths} />
          <Field label="Amount received (₹)"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
          <Button type="submit" look="primary" busy={busy}>Extend plan</Button>
        </form>}
        {can("venues.pause") && <Button look={suspended ? undefined : "danger"} busy={busy} onClick={() => void run(async () => { await api(`/platform/shops/${shop.id}/suspend`, "POST", { suspended: !suspended }); await finish(suspended ? "Venue resumed" : "Venue paused"); }, fail)}>
          {suspended ? "Resume venue" : "Pause venue"}
        </Button>}
      </div>
    </Sheet>
  );
}

export function VenuesPage() {
  const { can } = useAdmin();
  const shops = useApi<PlatformShop[]>("/platform/shops");
  const products = useApi<ProductInfo[]>("/platform/products");
  const [filter, setFilter] = useState(ALL);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const error = shops.error ?? products.error;
  if (error) return <div className="page"><PageTitle title="All venues" /><ErrorCard message={error} onRetry={() => { void shops.reload(); void products.reload(); }} /></div>;
  if (!shops.data || !products.data) return <div className="page"><PageTitle title="All venues" /><LoadingCard /></div>;

  const list = products.data;
  const productOf = (shop: PlatformShop) => list.find((item) => item.id === shop.product);
  const shown = shops.data.filter((shop) => filter === ALL || shop.product === filter);
  const open = shops.data.find((shop) => shop.id === openId);
  const openProduct = open && productOf(open);
  const running = shown.filter((shop) => shop.status === "active");
  const stats = [
    { label: "Active", value: running.length },
    { label: "Ending in 7 days", value: running.filter((shop) => shop.paidUntil - Date.now() < ENDING_SOON_MS).length },
    { label: "Payment due", value: shown.filter((shop) => shop.status === "grace").length },
    { label: "Ended or paused", value: shown.filter((shop) => shop.status === "expired" || shop.status === "suspended").length },
  ];
  return (
    <div className="page">
      <PageTitle title="All venues">{can("venues.create") && <Button look="primary" onClick={() => setAdding(true)}><PiPlusBold /> New account</Button>}</PageTitle>
      <Card><Chips label="Show" options={[{ value: ALL, label: "All" }, ...list.map((item) => ({ value: item.id, label: item.name }))]} value={filter} onChange={setFilter} /></Card>
      <div className="stats">{stats.map((stat) => <div key={stat.label} className="card stat"><span className="muted small">{stat.label}</span><strong>{stat.value}</strong></div>)}</div>
      {shown.length === 0 ? (
        <Card><EmptyState icon={<PiStorefrontDuotone />} title="No venues yet" text="Add a merchant's Gmail and pick a plan. They do the rest after signing in." /></Card>
      ) : (
        <Card flush title={`${shown.length} ${shown.length === 1 ? "venue" : "venues"}, soonest to end first`}>
          <ul className="list">
            {shown.map((shop) => (
              <li key={shop.id}><button type="button" className="list__item" onClick={() => setOpenId(shop.id)}><span className="grow"><span className="strong wrap-text">{titleOf(shop)}</span><br /><span className="muted small">{productOf(shop)?.name ?? shop.product} · until {formatDay(shop.paidUntil)}</span></span><StatusBadge status={shop.status} /></button></li>
            ))}
          </ul>
        </Card>
      )}
      {adding && list[0] && <NewAccount products={list} product={filter === ALL ? list[0].id : filter} onClose={() => setAdding(false)} onCreated={async (id) => { await shops.reload(); setAdding(false); setOpenId(id); }} />}
      {open && openProduct && <ManageVenue shop={open} product={openProduct} onClose={() => setOpenId(null)} onDone={shops.reload} />}
    </div>
  );
}
