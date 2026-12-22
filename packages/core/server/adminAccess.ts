import { createMiddleware } from "hono/factory";
import { adminCan, type AdminPermission, type AdminRole, type TeamRole } from "../shared/adminAccess.ts";
import type { AppEnv, Env } from "./env.ts";
import { forbidden } from "./http.ts";

/** Main admins come only from the PLATFORM_ADMIN_EMAILS secret. */
export function isMainAdmin(env: Env, email: string): boolean {
  return (env.PLATFORM_ADMIN_EMAILS ?? "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean).includes(email);
}

/** Read on every request, so removing someone or changing their role works at once. */
export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  const { email } = c.get("user");
  const role: AdminRole | undefined = isMainAdmin(c.env, email) ? "main"
    : (await c.env.DB.prepare("SELECT role FROM platform_members WHERE email = ?1").bind(email).first<{ role: TeamRole }>())?.role;
  if (!role) throw forbidden();
  c.set("adminRole", role);
  await next();
});

export const allowAdmin = (permission: AdminPermission) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!adminCan(c.get("adminRole"), permission)) throw forbidden();
    await next();
  });
