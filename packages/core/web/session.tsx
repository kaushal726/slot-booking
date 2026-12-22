/* Loading the site's settings and the signed-in person. Shared by the product sites and the admin site. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { PiLockKeyDuotone } from "react-icons/pi";
import { Button, Card, EmptyState, ErrorCard, LoadingCard } from "../../ui/src/index.tsx";
import type { AuthConfig } from "../shared/types.ts";
import { api, ApiFailure, messageOf, SESSION_ENDED } from "./api.ts";
import { ConfigContext, type SiteIdentity } from "./context.tsx";
import { SignIn } from "./SignIn.tsx";

export const Centered = ({ children }: { children: ReactNode }) => <main className="center">{children}</main>;

const NoAccess = ({ onSignOut }: { onSignOut: () => Promise<void> }) => (
  <Card><EmptyState icon={<PiLockKeyDuotone />} title="This account has no access" text="Ask the main admin to add this Gmail, or sign in with another one."><Button onClick={() => void onSignOut()}>Use another account</Button></EmptyState></Card>
);

/** `Me` is whatever this site's /me returns. */
export function RequireSession<Me>({ site, privacyPath, children }: { site: SiteIdentity; privacyPath?: string; children: (me: Me, signOut: () => Promise<void>) => ReactNode }) {
  const [state, setState] = useState<{ me: Me | null; error: string | null; blocked?: boolean; ready: boolean }>({ me: null, error: null, ready: false });
  const load = useCallback(async () => {
    try {
      setState({ me: await api<Me>("/me"), error: null, ready: true });
    } catch (error) {
      const status = error instanceof ApiFailure ? error.status : 0;
      setState({ me: null, error: status === 401 ? null : messageOf(error), blocked: status === 403, ready: true });
    }
  }, []);
  useEffect(() => {
    void load();
    const ended = () => setState({ me: null, error: null, ready: true });
    window.addEventListener(SESSION_ENDED, ended);
    return () => window.removeEventListener(SESSION_ENDED, ended);
  }, [load]);
  const signOut = useCallback(async () => {
    await api("/auth/logout", "POST").catch(() => undefined);
    setState({ me: null, error: null, ready: true });
  }, []);
  if (!state.ready) return <Centered><LoadingCard /></Centered>;
  if (state.blocked) return <Centered><NoAccess onSignOut={signOut} /></Centered>;
  if (state.error) return <Centered><ErrorCard message={state.error} onRetry={load} /></Centered>;
  if (!state.me) return <SignIn site={site} privacyPath={privacyPath} onSignedIn={load} />;
  return children(state.me, signOut);
}

export function WithConfig({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api<AuthConfig>("/auth/config").then(setConfig, (failure) => setError(messageOf(failure)));
  }, []);
  useEffect(load, [load]);
  if (!config) return <Centered>{error ? <ErrorCard message={error} onRetry={load} /> : <LoadingCard />}</Centered>;
  return <ConfigContext value={config}>{children}</ConfigContext>;
}
