/* Screens every product shares: team, plan, activity, venue details. */
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { PiCaretRightBold, PiDownloadSimpleBold, PiSignOutBold, PiTrashBold, PiUserPlusBold } from "react-icons/pi";
import { Badge, Button, Card, ErrorCard, Field, IconButton, LoadingCard, Notice, PageTitle, Sheet, useToast } from "../../ui/src/index.tsx";
import type { SubscriptionStatus } from "../shared/access.ts";
import { displayPhone, rupees } from "../shared/format.ts";
import type { AuditEntry, Member } from "../shared/types.ts";
import { api, useAction, useApi } from "./api.ts";
import { useBrand, useSession, useShop, type NavItem } from "./context.tsx";
import { InstallApp } from "./InstallApp.tsx";

export const formatDay = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const formatMoment = (ms: number) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function StatusBadge({ status }: { status: SubscriptionStatus }) {
  const looks = { active: ["good", "Active"], grace: ["warn", "Payment due"], expired: ["bad", "Ended"], suspended: ["bad", "Paused"] } as const;
  const [tone, label] = looks[status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function MorePage({ items }: { items: NavItem[] }) {
  const { name } = useBrand();
  const { base, account } = useShop();
  const { me, signOut } = useSession();
  return (
    <div className="page">
      <PageTitle title={account.shop.name}><StatusBadge status={account.status} /></PageTitle>
      <Card flush title="Manage">
        <ul className="list">
          {items.map((item) => (
            <li key={item.path}><Link className="list__item" to={`${base}/${item.path}`}><span className="brandmark brandmark--soft" aria-hidden><item.icon /></span><span className="grow strong">{item.label}</span><PiCaretRightBold aria-hidden /></Link></li>
          ))}
        </ul>
      </Card>
      <Card title="You">
        <div className="stack">
          <div><p className="strong">{me.user.name}</p><p className="muted small wrap-text">{me.user.email}</p></div>
          {me.shops.length > 1 && <Link className="btn" to="/venues">Switch venue</Link>}
          <InstallApp name={name} />
          <Button onClick={() => void signOut()}><PiSignOutBold /> Sign out</Button>
        </div>
      </Card>
    </div>
  );
}

export function TeamPage() {
  const { api: shopApi } = useShop();
  const toast = useToast();
  const members = useApi<Member[]>(`${shopApi}/members`);
  const [email, setEmail] = useState("");
  const [removing, setRemoving] = useState<Member | null>(null);
  const { busy, run } = useAction();
  const fail = (message: string) => toast(message, "bad");
  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => { await api(`${shopApi}/members`, "POST", { email }); setEmail(""); toast("Added to the team"); await members.reload(); }, fail);
  };
  const remove = (member: Member) => run(async () => { await api(`${shopApi}/members/${member.id}`, "DELETE"); setRemoving(null); toast("Removed from the team"); await members.reload(); }, fail);

  return (
    <div className="page">
      <PageTitle title="Team" />
      <Card title="Add staff">
        <form className="stack" onSubmit={add}>
          <Field label="Their Gmail address" hint="They sign in with this Gmail. Staff can manage bookings and take payments, but can't see reports or change prices and settings.">
            <input className="input" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <Button type="submit" look="primary" busy={busy}><PiUserPlusBold /> Add staff</Button>
        </form>
      </Card>
      {members.error ? <ErrorCard message={members.error} onRetry={members.reload} /> : !members.data ? <LoadingCard /> : (
        <Card flush title="Who has access">
          <ul className="list">
            {members.data.map((member) => (
              <li key={member.id} className="list__item">
                <div className="grow"><p className="strong wrap-text">{member.name ?? member.email}</p><p className="muted small wrap-text">{member.name ? member.email : "Hasn't signed in yet"}</p></div>
                <Badge tone={member.role === "owner" ? "accent" : undefined}>{member.role === "owner" ? "Owner" : "Staff"}</Badge>
                {member.role === "staff" && <IconButton label="Remove from team" onClick={() => setRemoving(member)}><PiTrashBold /></IconButton>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {removing && (
        <Sheet title="Remove from team?" onClose={() => setRemoving(null)} footer={<Button look="danger" block busy={busy} onClick={() => void remove(removing)}>Remove</Button>}>
          <p>They lose access straight away. Bookings they made stay as they are.</p>
        </Sheet>
      )}
    </div>
  );
}

const EXPORTS = [["bookings", "Bookings"], ["customers", "Customers"], ["payments", "Payments"]] as const;

export function PlanPage() {
  const { account, allowed, api: shopApi } = useShop();
  const usable = account.status === "active" || account.status === "grace";
  return (
    <div className="page">
      <PageTitle title="Your plan"><StatusBadge status={account.status} /></PageTitle>
      {account.status === "grace" && <Notice tone="warn">Your plan ended on {formatDay(account.paidUntil)}. Renew it now to avoid being locked out.</Notice>}
      {!usable && <Notice tone="bad">{account.status === "suspended" ? "Your venue is paused. Please contact support." : "Your plan has ended. Renew it to open your calendar and booking link again. Your data is safe."}</Notice>}
      <Card title={account.plan.name}>
        <div className="stack stack--tight">
          <p><span className="strong">{rupees(account.plan.pricePaise)}</span> per month</p>
          <p className="muted">{account.paidUntil > Date.now() ? "Paid until" : "Ended on"} {formatDay(account.paidUntil)}</p>
          <p className="hint">To renew, pay the person who set up your account. Your plan is extended as soon as they record it.</p>
        </div>
      </Card>
      {allowed("data.export") && (
        <Card title="Download your data">
          <div className="stack">
            <p className="muted small">Opens in Excel or Google Sheets.</p>
            <div className="chips">{EXPORTS.map(([key, label]) => <a key={key} className="btn" href={`/api${shopApi}/account/export/${key}`} download><PiDownloadSimpleBold /> {label}</a>)}</div>
          </div>
        </Card>
      )}
    </div>
  );
}

export function ActivityPage() {
  const { api: shopApi } = useShop();
  const entries = useApi<AuditEntry[]>(`${shopApi}/audit`);
  if (entries.error) return <div className="page"><PageTitle title="Activity" /><ErrorCard message={entries.error} onRetry={entries.reload} /></div>;
  return (
    <div className="page">
      <PageTitle title="Activity" />
      {!entries.data ? <LoadingCard /> : (
        <Card flush title="Who did what">
          <ul className="list">
            {entries.data.map((entry) => (
              <li key={entry.id} className="list__item"><div className="grow"><p className="strong">{entry.action}</p><p className="muted small wrap-text">{entry.actor}</p></div><time className="muted small">{formatMoment(entry.createdAt)}</time></li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

export function VenueDetailsCard() {
  const { account, api: shopApi, reload } = useShop();
  const toast = useToast();
  const { busy, run } = useAction();
  const [form, setForm] = useState({ name: account.shop.name, phone: displayPhone(account.shop.phone), address: account.shop.address, about: account.shop.about });
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => { await api(`${shopApi}/profile`, "PUT", form); await reload(); toast("Saved"); }, (message) => toast(message, "bad"));
  };
  return (
    <Card title="Venue details">
      <form className="stack" onSubmit={save}>
        <Field label="Venue name"><input className="input" required minLength={2} maxLength={60} value={form.name} onChange={set("name")} /></Field>
        <Field label="WhatsApp number" hint="Players' requests arrive on this number."><input className="input" type="tel" inputMode="tel" required value={form.phone} onChange={set("phone")} /></Field>
        <Field label="Address"><input className="input" maxLength={200} value={form.address} onChange={set("address")} /></Field>
        <Field label="Good to know (optional)" hint="Shown on your booking page, for example parking or shoe rules."><textarea className="input" maxLength={300} value={form.about} onChange={set("about")} /></Field>
        <Button type="submit" look="primary" busy={busy}>Save details</Button>
      </form>
    </Card>
  );
}
