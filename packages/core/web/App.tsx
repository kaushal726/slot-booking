import { StrictMode, useCallback, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useParams } from "react-router";
import { PiClockCounterClockwiseBold, PiCreditCardBold, PiDotsThreeCircleBold, PiSignOutBold, PiStorefrontDuotone, PiUsersThreeBold } from "react-icons/pi";
import { Button, Card, EmptyState, ErrorCard, LoadingCard, PageTitle, ToastProvider } from "../../ui/src/index.tsx";
import { isUsable, type Permission } from "../shared/access.ts";
import type { Account, AuthConfig, Me } from "../shared/types.ts";
import { api, ApiFailure, messageOf, PLAN_ENDED, SESSION_ENDED, useApi } from "./api.ts";
import { BrandContext, ConfigContext, SessionContext, ShopContext, shopValue, useBrand, useSession, useShop, type Brand, type NavItem, type WebModule } from "./context.tsx";
import { ActivityPage, MorePage, PlanPage, StatusBadge, TeamPage } from "./pages.tsx";
import { PlatformPage } from "./PlatformPage.tsx";
import { SignIn } from "./SignIn.tsx";

const CORE_NAV: NavItem[] = [
  { path: "team", label: "Team", icon: PiUsersThreeBold, permission: "members.manage" },
  { path: "activity", label: "Activity", icon: PiClockCounterClockwiseBold, permission: "audit.view" },
  { path: "plan", label: "Plan and data", icon: PiCreditCardBold, permission: "shop.view" },
];

const Centered = ({ children }: { children: ReactNode }) => <main className="center">{children}</main>;

function RequireSession({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ me: Me | null; error: string | null; ready: boolean }>({ me: null, error: null, ready: false });
  const load = useCallback(async () => {
    try {
      setState({ me: await api<Me>("/me"), error: null, ready: true });
    } catch (error) {
      const signedOut = error instanceof ApiFailure && error.status === 401;
      setState({ me: null, error: signedOut ? null : messageOf(error), ready: true });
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
  if (state.error) return <Centered><ErrorCard message={state.error} onRetry={load} /></Centered>;
  if (!state.me) return <SignIn onSignedIn={load} />;
  return <SessionContext value={{ me: state.me, signOut }}>{children}</SessionContext>;
}

function TopBar({ title }: { title: string }) {
  const brand = useBrand();
  const { me, signOut } = useSession();
  return (
    <header className="topbar">
      <Link to="/" className="brandmark" aria-label="Home"><brand.icon aria-hidden /></Link>
      <p className="grow strong wrap-text">{title}</p>
      {(me.shops.length > 1 || me.isPlatformAdmin) && <Link className="btn" to="/venues">Venues</Link>}
      <button type="button" className="btn btn--icon tab--wide" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}><PiSignOutBold /></button>
    </header>
  );
}

function Home() {
  const { me } = useSession();
  const only = me.shops[0];
  if (me.isPlatformAdmin && me.shops.length === 0) return <Navigate to="/platform" replace />;
  if (only && me.shops.length === 1) return <Navigate to={`/s/${only.id}`} replace />;
  return <Navigate to="/venues" replace />;
}

const Plain = () => <div className="shell" style={{ display: "flex" }}><TopBar title={useBrand().name} /><main className="shell__main"><Outlet /></main></div>;

function Venues() {
  const { me, signOut } = useSession();
  return (
    <div className="page">
      <PageTitle title="Your venues">{me.isPlatformAdmin && <Link className="btn btn--primary" to="/platform">Manage all</Link>}</PageTitle>
      {me.shops.length === 0 ? (
        <Card><EmptyState icon={<PiStorefrontDuotone />} title="No venue on this account" text={`You're signed in as ${me.user.email}. Ask the owner to add this Gmail, or sign in with another one.`}><Button onClick={() => void signOut()}>Use another account</Button></EmptyState></Card>
      ) : (
        <Card flush title="Pick one to open"><ul className="list">{me.shops.map((shop) => <li key={shop.id}><Link className="list__item" to={`/s/${shop.id}`}><span className="grow strong">{shop.name}</span><StatusBadge status={shop.status} /></Link></li>)}</ul></Card>
      )}
    </div>
  );
}

function PlatformGate() {
  return useSession().me.isPlatformAdmin ? <PlatformPage /> : <Navigate to="/" replace />;
}

function NavTab({ item, className = "" }: { item: NavItem; className?: string }) {
  const { base } = useShop();
  return <NavLink to={`${base}/${item.path}`} className={`tab ${className}`}><item.icon aria-hidden /><span>{item.label}</span>{item.Count && <item.Count />}</NavLink>;
}

function ShopShell({ module }: { module: WebModule }) {
  const { shopId } = useParams();
  const account = useApi<Account>(`/shops/${shopId}/account`);
  const { reload } = account;
  useEffect(() => {
    const recheck = () => void reload();
    window.addEventListener(PLAN_ENDED, recheck);
    return () => window.removeEventListener(PLAN_ENDED, recheck);
  }, [reload]);
  if (!account.data) return <Centered>{account.error ? <ErrorCard message={account.error} onRetry={reload} /> : <LoadingCard />}</Centered>;
  const value = shopValue(account.data, reload);
  const open = isUsable(account.data.status);
  const visible = (items: NavItem[]) => items.filter((item) => value.allowed(item.permission));
  return (
    <ShopContext value={value}>
      <div className="shell">
        <TopBar title={account.data.shop.name} />
        <main className="shell__main">{open ? <Outlet /> : <PlanPage />}</main>
        {open && (
          <nav className="tabs" aria-label="Main">
            {visible(module.tabs).map((item) => <NavTab key={item.path} item={item} />)}
            {visible([...module.more, ...CORE_NAV]).map((item) => <NavTab key={item.path} item={item} className="tab--wide" />)}
            <NavLink to={`${value.base}/more`} className="tab tab--narrow"><PiDotsThreeCircleBold aria-hidden /><span>More</span></NavLink>
          </nav>
        )}
      </div>
    </ShopContext>
  );
}

/** Hides screens a role can't use. The server refuses them anyway. */
function Allowed({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { allowed, base } = useShop();
  return allowed(permission) ? children : <Navigate to={base} replace />;
}
function More({ module }: { module: WebModule }) {
  const { allowed } = useShop();
  return <MorePage items={[...module.more, ...CORE_NAV].filter((item) => allowed(item.permission))} />;
}

function App({ module }: { module: WebModule }) {
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api<AuthConfig>("/auth/config").then(setConfig, (failure) => setError(messageOf(failure)));
  }, []);
  useEffect(load, [load]);
  if (!config) return <Centered>{error ? <ErrorCard message={error} onRetry={load} /> : <LoadingCard />}</Centered>;
  const first = module.tabs[0];
  return (
    <ConfigContext value={config}>
      <Routes>
        {module.publicRoutes.map((route) => <Route key={route.path} path={route.path} element={route.element} />)}
        <Route element={<RequireSession><Outlet /></RequireSession>}>
          <Route index element={<Home />} />
          <Route element={<Plain />}>
            <Route path="venues" element={<Venues />} />
            <Route path="platform" element={<PlatformGate />} />
          </Route>
          <Route path="s/:shopId" element={<ShopShell module={module} />}>
            {first && <Route index element={<Navigate to={first.path} replace />} />}
            {module.routes.map((route) => <Route key={route.path} path={route.path} element={<Allowed permission={route.permission}>{route.element}</Allowed>} />)}
            <Route path="team" element={<Allowed permission="members.manage"><TeamPage /></Allowed>} />
            <Route path="activity" element={<Allowed permission="audit.view"><ActivityPage /></Allowed>} />
            <Route path="plan" element={<PlanPage />} />
            <Route path="more" element={<More module={module} />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ConfigContext>
  );
}

export function startApp(brand: Brand, module: WebModule): void {
  const root = document.getElementById("root");
  if (!root) throw new Error("Missing #root");
  createRoot(root).render(
    <StrictMode><BrandContext value={brand}><ToastProvider><BrowserRouter><App module={module} /></BrowserRouter></ToastProvider></BrandContext></StrictMode>,
  );
}
