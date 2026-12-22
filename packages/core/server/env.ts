import type { AdminRole } from "../shared/adminAccess.ts";
import type { Role } from "../shared/access.ts";
import type { TenantDb } from "./tenantDb.ts";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Public address of the site. Requests on any other host are redirected to it. Empty locally. */
  PUBLIC_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  TURNSTILE_SITE_KEY?: string;
  /** Secret. */
  TURNSTILE_SECRET?: string;
  /** Secret, admin site only: comma-separated Google emails of the main admins. */
  PLATFORM_ADMIN_EMAILS?: string;
  /** "1" only in .dev.vars. Ignored unless the host is this computer. */
  DEV_AUTH?: string;
}

export interface SessionUser { id: string; email: string; name: string }

export interface ShopContext {
  id: string;
  name: string;
  slug: string;
  phone: string;
  timezone: string;
  role: Role;
  paidUntil: number;
  suspendedAt: number | null;
  modules: string[];
}

export interface AppEnv {
  Bindings: Env;
  Variables: { user: SessionUser; shop: ShopContext; adminRole: AdminRole; tenant: TenantDb };
}
