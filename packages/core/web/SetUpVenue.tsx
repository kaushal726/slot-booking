/* The owner's first screen. The admin adds only a Gmail and a plan; the owner fills in the rest once. */
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { Button, Card, Field, Notice, PageTitle } from "../../ui/src/index.tsx";
import { api, useAction } from "./api.ts";
import { useShop } from "./context.tsx";

export function SetUpVenue({ next }: { next: string }) {
  const { api: shopApi, reload } = useShop();
  const navigate = useNavigate();
  const { busy, run } = useAction();
  const [form, setForm] = useState({ name: "", phone: "", address: "" });
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => { await api(`${shopApi}/profile`, "PUT", { ...form, about: "" }); void navigate(next, { replace: true }); await reload(); }, setError);
  };
  return (
    <div className="page">
      <PageTitle title="Set up your venue" />
      <Card>
        <form className="stack" onSubmit={save}>
          <p className="muted">You do this once. Next, you add your prices and timings.</p>
          {error && <Notice tone="bad">{error}</Notice>}
          <Field label="Venue name"><input className="input" required minLength={2} maxLength={60} value={form.name} onChange={set("name")} /></Field>
          <Field label="WhatsApp number" hint="Players' requests arrive on this number."><input className="input" type="tel" inputMode="tel" required value={form.phone} onChange={set("phone")} /></Field>
          <Field label="Address"><input className="input" required maxLength={200} value={form.address} onChange={set("address")} /></Field>
          <Button type="submit" look="primary" busy={busy}>Save and continue</Button>
        </form>
      </Card>
    </div>
  );
}
