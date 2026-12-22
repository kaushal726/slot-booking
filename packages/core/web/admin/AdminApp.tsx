/* The admin site: one place to run every product. */
import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, NavLink, Route, Routes } from "react-router";
import { PiLinkBold, PiSignOutBold, PiStorefrontBold, PiUsersThreeBold } from "react-icons/pi";
import { ToastProvider } from "../../../ui/src/index.tsx";
import { adminCan } from "../../shared/adminAccess.ts";
import type { AdminMe } from "../../shared/types.ts";
import type { SiteIdentity } from "../context.tsx";
import { InstallApp } from "../InstallApp.tsx";
import { RequireSession, WithConfig } from "../session.tsx";
import { AdminTeamPage } from "./AdminTeamPage.tsx";
import { AdminContext, useAdmin } from "./context.tsx";
import { LinksPage } from "./LinksPage.tsx";
import { VenuesPage } from "./VenuesPage.tsx";

function Shell({ site, children }: { site: SiteIdentity; children: ReactNode }) {
  const { signOut, can } = useAdmin();
  return (
    <div className="shell">
      <header className="topbar">
        <span className="brandmark" aria-hidden><site.icon /></span>
        <p className="grow strong wrap-text">{site.name}</p>
        <InstallApp name={site.name} compact />
        <button type="button" className="btn btn--icon" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}><PiSignOutBold /></button>
      </header>
      <main className="shell__main">{children}</main>
      <nav className="tabs" aria-label="Main">
        <NavLink to="/venues" className="tab"><PiStorefrontBold aria-hidden /><span>Venues</span></NavLink>
        <NavLink to="/links" className="tab"><PiLinkBold aria-hidden /><span>Links</span></NavLink>
        {can("team.manage") && <NavLink to="/team" className="tab"><PiUsersThreeBold aria-hidden /><span>Team</span></NavLink>}
      </nav>
    </div>
  );
}

function Pages() {
  const { can } = useAdmin();
  return (
    <Routes>
      <Route path="venues" element={<VenuesPage />} />
      <Route path="links" element={<LinksPage />} />
      {can("team.manage") && <Route path="team" element={<AdminTeamPage />} />}
      <Route path="*" element={<Navigate to="/venues" replace />} />
    </Routes>
  );
}

export function startAdminApp(site: SiteIdentity): void {
  const root = document.getElementById("root");
  if (!root) throw new Error("Missing #root");
  createRoot(root).render(
    <StrictMode><ToastProvider><BrowserRouter><WithConfig>
      <RequireSession<AdminMe> site={site}>
        {(me, signOut) => <AdminContext value={{ me, signOut, can: (permission) => adminCan(me.role, permission) }}><Shell site={site}><Pages /></Shell></AdminContext>}
      </RequireSession>
    </WithConfig></BrowserRouter></ToastProvider></StrictMode>,
  );
}
