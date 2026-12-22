/* Main admin only: who helps run the service, and what each person may do. */
import { useState, type FormEvent } from "react";
import { PiPencilSimpleBold, PiUserPlusBold } from "react-icons/pi";
import { Badge, Button, Card, Chips, ErrorCard, Field, IconButton, LoadingCard, PageTitle, Sheet, useToast } from "../../../ui/src/index.tsx";
import type { TeamRole } from "../../shared/adminAccess.ts";
import type { AdminMember } from "../../shared/types.ts";
import { api, useAction, useApi } from "../api.ts";
import { useAdmin } from "./context.tsx";

const TEAM = "/platform/team";
const ROLES: { value: TeamRole; label: string; about: string }[] = [
  { value: "manager", label: "Manager", about: "Can add venues, record plan payments and pause venues." },
  { value: "viewer", label: "Viewer", about: "Can see venues and their plan status, but can't change anything." },
];
const roleOf = (role: TeamRole) => ROLES.find((item) => item.value === role);

function RolePicker({ role, onChange }: { role: TeamRole; onChange: (role: TeamRole) => void }) {
  return <div className="stack"><Chips label="Role" options={ROLES} value={role} onChange={onChange} /><p className="hint">{roleOf(role)?.about}</p></div>;
}

function EditMember({ member, onClose, onDone }: { member: AdminMember; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const { busy, run } = useAction();
  const [role, setRole] = useState(member.role);
  const [confirming, setConfirming] = useState(false);
  const send = (method: "PATCH" | "DELETE", message: string) => run(async () => {
    await api(`${TEAM}/${member.id}`, method, method === "PATCH" ? { role } : undefined);
    toast(message); await onDone(); onClose();
  }, (message_) => toast(message_, "bad"));
  return (
    <Sheet title={member.name ?? "Team member"} onClose={onClose} footer={<Button look="primary" block busy={busy} onClick={() => void send("PATCH", "Role saved")}>Save role</Button>}>
      <div className="stack">
        <p className="muted wrap-text">{member.email}</p>
        <RolePicker role={role} onChange={setRole} />
        <Button look="danger" busy={busy} onClick={() => (confirming ? void send("DELETE", "Removed from the team") : setConfirming(true))}>{confirming ? "Yes, remove access" : "Remove from team"}</Button>
      </div>
    </Sheet>
  );
}

export function AdminTeamPage() {
  const { me } = useAdmin();
  const toast = useToast();
  const { busy, run } = useAction();
  const members = useApi<AdminMember[]>(TEAM);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TeamRole>("manager");
  const [editing, setEditing] = useState<AdminMember | null>(null);
  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => { await api(TEAM, "POST", { email, role }); setEmail(""); toast("Added to the team"); await members.reload(); }, (message) => toast(message, "bad"));
  };
  return (
    <div className="page">
      <PageTitle title="Admin team" />
      <Card title="Add a person">
        <form className="stack" onSubmit={add}>
          <Field label="Their Gmail address" hint="They sign in here with this Gmail."><input className="input" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
          <RolePicker role={role} onChange={setRole} />
          <Button type="submit" look="primary" busy={busy}><PiUserPlusBold /> Add to team</Button>
        </form>
      </Card>
      {members.error ? <ErrorCard message={members.error} onRetry={members.reload} /> : !members.data ? <LoadingCard /> : (
        <Card flush title="Who has access">
          <ul className="list">
            <li className="list__item"><div className="grow"><p className="strong wrap-text">{me.user.name}</p><p className="muted small wrap-text">{me.user.email}</p></div><Badge tone="accent">Main admin</Badge></li>
            {members.data.map((member) => (
              <li key={member.id} className="list__item">
                <div className="grow"><p className="strong wrap-text">{member.name ?? member.email}</p><p className="muted small wrap-text">{member.name ? member.email : "Hasn't signed in yet"}</p></div>
                <Badge>{roleOf(member.role)?.label}</Badge>
                <IconButton label="Change role or remove" onClick={() => setEditing(member)}><PiPencilSimpleBold /></IconButton>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {editing && <EditMember member={editing} onClose={() => setEditing(null)} onDone={members.reload} />}
    </div>
  );
}
