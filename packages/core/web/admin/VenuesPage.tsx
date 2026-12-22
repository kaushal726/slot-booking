/* The single dashboard for the people who run the SaaS: venues of every product, plan payments, pause. */
import { useState, type FormEvent } from "react";
import { PiPlusBold, PiStorefrontDuotone, PiWhatsappLogoBold } from "react-icons/pi";
import { Button, Card, Chips, EmptyState, ErrorCard, Field, LoadingCard, Notice, PageTitle, Sheet, useToast } from "../../../ui/src/index.tsx";
import { displayPhone, whatsappLink } from "../../shared/format.ts";
import { DAY_MS } from "../../shared/time.ts";
import type { PlatformShop, ProductInfo } from "../../shared/types.ts";
import { api, useAction, useApi } from "../api.ts";
import { useAdmin } from "./context.tsx";
import { customerUrl, LinkRow } from "./LinksPage.tsx";
import { formatDay, StatusBadge } from "../pages.tsx";

const TRIAL_DAYS = 14;
const ENDING_SOON_MS = 7 * DAY_MS;
const ALL = "all";
const MONTH_CHOICES = [1, 3, 6, 12];
const toSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

const welcomeMessage = (shop: PlatformShop, site: string) =>
  `Hi, ${shop.name} is ready.\n\n1. Open ${site} and sign in with ${shop.ownerEmail}\n2. Go to Venue setup and add your timings and prices\n3. Share this link with your players: ${site}/v/${shop.slug}`;

function NewVenue({ products, product, onClose, onCreated }: { products: ProductInfo[]; product: string; onClose: () => void; onCreated: (id: string) => Promise<void> }) {
  const [form, setForm] = useState({ product, name: "", slug: "", phone: "", ownerEmail: "" });
  const [error, setError] = useState<string | null>(null);
  const change = (part: Partial<typeof form>) => setForm((current) => ({ ...current, ...part }));
  const { busy, run } = useAction();
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => { const { id } = await api<{ id: string }>("/platform/shops", "POST", { ...form, trialDays: TRIAL_DAYS }); await onCreated(id); }, setError);
  };
  const site = products.find((item) => item.id === form.product)?.url ?? "";
  return (
    <Sheet title="New venue" onClose={onClose} footer={<Button type="submit" form="new-venue" look="primary" block busy={busy}>Create with {TRIAL_DAYS}-day trial</Button>}>
      <form id="new-venue" className="stack" onSubmit={save}>
        {error && <Notice tone="bad">{error}</Notice>}
        <Chips label="Type" options={products.map((item) => ({ value: item.id, label: item.name }))} value={form.product} onChange={(value) => change({ product: value })} />
        <Field label="Venue name"><input className="input" required minLength={2} value={form.name} onChange={(event) => change({ name: event.target.value, slug: toSlug(event.target.value) })} /></Field>
        <Field label="Link name" hint={`Players open ${site.replace("https://", "")}/v/${form.slug || "venue-name"}`}><input className="input" required minLength={3} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={form.slug} onChange={(event) => change({ slug: event.target.value.toLowerCase() })} /></Field>
        <Field label="Owner's Gmail"><input className="input" type="email" required value={form.ownerEmail} onChange={(event) => change({ ownerEmail: event.target.value })} /></Field>
        <Field label="WhatsApp number"><input className="input" type="tel" required value={form.phone} onChange={(event) => change({ phone: event.target.value })} /></Field>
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
  const suspended = shop.status === "suspended";
  return (
    <Sheet title={shop.name} onClose={onClose}>
      <div className="stack">
        <div className="row row--between"><span className="muted">Paid until {formatDay(shop.paidUntil)}</span><StatusBadge status={shop.status} /></div>
        <p className="small wrap-text">{shop.ownerEmail}<br />{displayPhone(shop.phone)}</p>
        <LinkRow label="Customer booking page" url={customerUrl(product, shop)} />
        <LinkRow label="Owner and staff sign-in" url={product.url} />
        <a className="btn btn--whatsapp" href={whatsappLink(shop.phone, welcomeMessage(shop, product.url))} target="_blank" rel="noreferrer"><PiWhatsappLogoBold /> Send sign-in steps to owner</a>
        {can("plans.record") && <form className="stack" onSubmit={pay}>
          <p className="label">Record a plan payment</p>
          <Chips label="Months" options={MONTH_CHOICES.map((value) => ({ value, label: value === 1 ? "1 month" : `${value} months` }))} value={months} onChange={setMonths} />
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
      <PageTitle title="All venues">{can("venues.create") && <Button look="primary" onClick={() => setAdding(true)}><PiPlusBold /> New venue</Button>}</PageTitle>
      <Card><Chips label="Show" options={[{ value: ALL, label: "All" }, ...list.map((item) => ({ value: item.id, label: item.name }))]} value={filter} onChange={setFilter} /></Card>
      <div className="stats">{stats.map((stat) => <div key={stat.label} className="card stat"><span className="muted small">{stat.label}</span><strong>{stat.value}</strong></div>)}</div>
      {shown.length === 0 ? (
        <Card><EmptyState icon={<PiStorefrontDuotone />} title="No venues yet" text="Add a venue and its owner can sign in with their Gmail." /></Card>
      ) : (
        <Card flush title={`${shown.length} ${shown.length === 1 ? "venue" : "venues"}, soonest to end first`}>
          <ul className="list">
            {shown.map((shop) => (
              <li key={shop.id}><button type="button" className="list__item" onClick={() => setOpenId(shop.id)}><span className="grow"><span className="strong">{shop.name}</span><br /><span className="muted small">{productOf(shop)?.name ?? shop.product} · until {formatDay(shop.paidUntil)}</span></span><StatusBadge status={shop.status} /></button></li>
            ))}
          </ul>
        </Card>
      )}
      {adding && list[0] && <NewVenue products={list} product={filter === ALL ? list[0].id : filter} onClose={() => setAdding(false)} onCreated={async (id) => { await shops.reload(); setAdding(false); setOpenId(id); }} />}
      {open && openProduct && <ManageVenue shop={open} product={openProduct} onClose={() => setOpenId(null)} onDone={shops.reload} />}
    </div>
  );
}
