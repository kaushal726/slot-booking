import type { AuditEntry } from "../shared/types.ts";
import { newId } from "./ids.ts";
import type { TenantDb } from "./tenantDb.ts";

export function auditStatement(tenant: TenantDb, actorId: string, action: string, detail = ""): D1PreparedStatement {
  return tenant.sql("INSERT INTO audit_log (shop_id, id, actor_id, action, detail, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    newId(), actorId, action, detail, Date.now());
}

export const audit = (tenant: TenantDb, actorId: string, action: string, detail = "") => auditStatement(tenant, actorId, action, detail).run();

const PAGE = 100;

export function recentAudit(tenant: TenantDb): Promise<AuditEntry[]> {
  return tenant.all<AuditEntry>(
    `SELECT a.id, u.name AS actor, a.action, a.detail, a.created_at AS createdAt FROM audit_log a JOIN users u ON u.id = a.actor_id
     WHERE a.shop_id = ?1 ORDER BY a.created_at DESC LIMIT ?2`, PAGE);
}
