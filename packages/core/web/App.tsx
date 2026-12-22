import { StrictMode, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useParams } from "react-router";
import { PiClockCounterClockwiseBold, PiCreditCardBold, PiDotsThreeCircleBold, PiSignOutBold, PiStorefrontDuotone, PiUsersThreeBold } from "react-icons/pi";
import { Button, Card, EmptyState, ErrorCard, LoadingCard, PageTitle, ToastProvider } from "../../ui/src/index.tsx";
import { isUsable, needsSetUp, type Permission } from "../shared/access.ts";
import type { Account, Me } from "../shared/types.ts";
import { PLAN_ENDED, useApi } from "./api.ts";
import { BrandContext, SessionContext, ShopContext, shopValue, useBrand, useSession, useShop, type Brand, type NavItem, type WebModule } from "./context.tsx";
import { ActivityPage, MorePage, PlanPage, StatusBadge, TeamPage } from "./pages.tsx";
import { PrivacyPage } from "./PrivacyPage.tsx";
import { SetUpVenue } from "./SetUpVenue.tsx";
import { Centered, RequireSession, WithConfig } from "./session.tsx";

const PRIVACY_PATH = "/privacy";
const CORE_NAV: NavItem[] = [
  { path: "team", label: "Team", icon: PiUsersThreeBold, permission: "members.manage" },
  { path: "activity", label: "Activity", icon: PiClockCounterClockwiseBold, permission: "audit.view" },
  { path: "plan", label: "Plan and data", icon: PiCreditCardBold, permission: "shop.view" },
];

function Session({ children }: { children: ReactNode }) {
  return <RequireSession<Me> site={useBrand()} privacyPath={PRIVACY_PATH}>{(me, signOut) => <SessionContext value={{ me, signOut }}>{children}</SessionContext>}</RequireSession>;
}

function TopBar({ title }: { title: string }) {
  const brand = useBrand();
  const { me, signOut } = useSession();
  return (
    <header className="topbar">
      <Link to="/" className="brandmark" aria-label="Home"><brand.icon aria-hidden /></Link>
      <p className="grow strong wrap-text">{title}</p>
      {me.shops.length > 1 && <Link className="btn" to="/venues">Venues</Link>}
      <button type="button" className="btn btn--icon tab--wide" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}><PiSignOutBold /></button>
    </header>
  );
}

function Home() {
  const { me } = useSession();
  const only = me.shops[0];
  if (only && me.shops.length === 1) return <Navigate to={`/s/${only.id}`} replace />;
  return <Navigate to="/venues" replace />;
}

const Plain = () => <div className="shell" style={{ display: "flex" }}><TopBar title={useBrand().name} /><main className="shell__main"><Outlet /></main></div>;

function Venues() {
  const { me, signOut } = useSession();
  return (
    <div className="page">
      <PageTitle title="Your venues" />
      {me.shops.length === 0 ? (
        <Card><EmptyState icon={<PiStorefrontDuotone />} title="No venue on this account" text={`You're signed in as ${me.user.email}. Ask the owner to add this Gmail, or sign in with another one.`}><Button onClick={() => void signOut()}>Use another account</Button></EmptyState></Card>
      ) : (
        <Card flush title="Pick one to open"><ul className="list">{me.shops.map((shop) => <li key={shop.id}><Link className="list__item" to={`/s/${shop.id}`}><span className="grow strong">{shop.name}</span><StatusBadge status={shop.status} /></Link></li>)}</ul></Card>
      )}
    </div>
  );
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
  const settingUp = open && needsSetUp(account.data.shop);
  const visible = (items: NavItem[]) => items.filter((item) => value.allowed(item.permission));
  return (
    <ShopContext value={value}>
      <div className="shell">
        <TopBar title={account.data.shop.name || "New venue"} />
        <main className="shell__main">{settingUp ? <SetUpVenue next={`${value.base}/${module.setUpPath}`} /> : open ? <Outlet /> : <PlanPage />}</main>
        {open && !settingUp && (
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
  const first = module.tabs[0];
  return (
    <WithConfig>
      <Routes>
        {module.publicRoutes.map((route) => <Route key={route.path} path={route.path} element={route.element} />)}
        <Route path={PRIVACY_PATH.slice(1)} element={<PrivacyPage />} />
        <Route element={<Session><Outlet /></Session>}>
          <Route index element={<Home />} />
          <Route element={<Plain />}>
            <Route path="venues" element={<Venues />} />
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
    </WithConfig>
  );
}

export function startApp(brand: Brand, module: WebModule): void {
  const root = document.getElementById("root");
  if (!root) throw new Error("Missing #root");
  createRoot(root).render(
    <StrictMode><BrandContext value={brand}><ToastProvider><BrowserRouter><App module={module} /></BrowserRouter></ToastProvider></BrandContext></StrictMode>,
  );
}
