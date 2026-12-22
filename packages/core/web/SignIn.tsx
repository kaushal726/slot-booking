import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Field, Notice } from "../../ui/src/index.tsx";
import { api, messageOf, useAction } from "./api.ts";
import { useConfig, type SiteIdentity } from "./context.tsx";
import { loadScript } from "./externalScript.ts";
import { InstallApp } from "./InstallApp.tsx";

const GOOGLE_SCRIPT = "https://accounts.google.com/gsi/client";
interface GoogleId {
  initialize(options: { client_id: string; callback: (reply: { credential: string }) => void; ux_mode: "popup" }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
}
declare global { interface Window { google?: { accounts: { id: GoogleId } } } }

export function SignIn({ site, privacyPath, onSignedIn }: { site: SiteIdentity; privacyPath?: string; onSignedIn: () => Promise<void> }) {
  const { googleClientId, devLogin } = useConfig();
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const { busy, run } = useAction();
  const button = useRef<HTMLDivElement>(null);
  const done = useRef(onSignedIn);
  done.current = onSignedIn;

  useEffect(() => {
    if (!googleClientId) return;
    loadScript(GOOGLE_SCRIPT).then(() => {
      const google = window.google?.accounts.id;
      if (!google || !button.current) return;
      google.initialize({
        client_id: googleClientId, ux_mode: "popup",
        callback: ({ credential }) => { api("/auth/google", "POST", { credential }).then(() => done.current()).catch((failure) => setError(messageOf(failure))); },
      });
      google.renderButton(button.current, { theme: "outline", size: "large", text: "continue_with", shape: "pill", width: Math.min(340, button.current.clientWidth) });
    }).catch(() => setError("Couldn't load Google sign-in. Check your internet and try again."));
  }, [googleClientId]);

  const devSignIn = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => { await api("/auth/dev", "POST", { email }); await onSignedIn(); }, setError);
  };

  return (
    <main className="center">
      <div className="card card__body stack">
        <div className="row"><span className="brandmark" aria-hidden><site.icon /></span><h1>{site.name}</h1></div>
        <p className="muted">{site.tagline}</p>
        {error && <Notice tone="bad">{error}</Notice>}
        {googleClientId ? <div ref={button} style={{ minHeight: 44 }} /> : !devLogin && <Notice tone="warn">Sign-in isn't set up yet.</Notice>}
        {devLogin && (
          <form className="stack" onSubmit={devSignIn}>
            <Field label="Test sign-in" hint="Only on this computer, for emails ending in .test">
              <input className="input" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            </Field>
            <Button type="submit" look="primary" block busy={busy}>Sign in</Button>
          </form>
        )}
        <p className="hint">{site.signInHint}</p>
        <InstallApp name={site.name} />
        {privacyPath && <a className="btn" href={privacyPath}>Privacy</a>}
      </div>
    </main>
  );
}
