import type { Hono } from "hono";
import type { CsvRow } from "./csv.ts";
import type { AppEnv } from "./env.ts";
import type { TenantDb } from "./tenantDb.ts";

/** What a feature module gives the app. Routes sit under /api/shops/:shopId/<name>, behind every access check. */
export interface ServerModule {
  name: string;
  routes: Hono<AppEnv>;
  /** Open to anyone, under /api/public/<name>. The module must check the shop itself with `openShopBySlug`. */
  publicRoutes?: (product: string) => Hono<AppEnv>;
  exports?: Record<string, (tenant: TenantDb, timezone: string) => Promise<CsvRow[]>>;
  /** Statements that prepare a newly created shop. */
  setUpShop?: (tenant: TenantDb) => D1PreparedStatement[];
}
