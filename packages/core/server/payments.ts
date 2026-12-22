/* The money ledger. Entries are only ever added; a mistake is fixed with a reversal entry. */
import type { PaymentEntry, PaymentKind, PaymentMethod } from "../shared/types.ts";
import { ApiError, badInput, notFound } from "./http.ts";
import type { TenantDb } from "./tenantDb.ts";

export interface PaymentSource { module: string; id: string }

interface NewEntry {
  /** Chosen by the client, so a retry after a dropped connection is recorded once. */
  id: string;
  source: PaymentSource;
  kind: Exclude<PaymentKind, "reversal">;
  amountPaise: number;
  method: PaymentMethod;
  /** The most this source may have received in total. */
  capPaise: number;
  localDate: string;
  userId: string;
}

const NET = "(SELECT COALESCE(SUM(effect_paise), 0) FROM payments WHERE shop_id = ?1 AND source_module = ?3 AND source_id = ?4)";

async function sameEntryExists(tenant: TenantDb, id: string, source: PaymentSource, effect: number): Promise<boolean> {
  const row = await tenant.first<{ module: string; sourceId: string; effect: number }>(
    "SELECT source_module AS module, source_id AS sourceId, effect_paise AS effect FROM payments WHERE shop_id = ?1 AND id = ?2", id);
  if (!row) return false;
  if (row.module !== source.module || row.sourceId !== source.id || row.effect !== effect) throw new ApiError(409, "This entry was already recorded with other details.", "duplicate");
  return true;
}

export async function recordPayment(tenant: TenantDb, entry: NewEntry): Promise<void> {
  const effect = entry.kind === "payment" ? entry.amountPaise : -entry.amountPaise;
  if (await sameEntryExists(tenant, entry.id, entry.source, effect)) return;
  // The limits are checked inside the insert, so two people taking money together can't pass them.
  const result = await tenant.sql(
    `INSERT INTO payments (id, shop_id, source_module, source_id, kind, effect_paise, method, local_date, created_by, created_at)
     SELECT ?2, ?1, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10
     WHERE ${NET} + ?6 >= 0 AND (?6 < 0 OR ${NET} + ?6 <= ?11)
     ON CONFLICT (id) DO NOTHING`,
    entry.id, entry.source.module, entry.source.id, entry.kind, effect, entry.method, entry.localDate, entry.userId, Date.now(), entry.capPaise,
  ).run();
  if (result.meta.changes > 0 || (await sameEntryExists(tenant, entry.id, entry.source, effect))) return;
  throw badInput(entry.kind === "payment" ? "The amount is more than what is due." : "The refund is more than what was received.", "amount");
}

export async function reversePayment(tenant: TenantDb, input: { id: string; paymentId: string; source: PaymentSource; localDate: string; userId: string }): Promise<void> {
  const original = await tenant.first<{ kind: PaymentKind }>(
    "SELECT kind FROM payments WHERE shop_id = ?1 AND id = ?2 AND source_module = ?3 AND source_id = ?4", input.paymentId, input.source.module, input.source.id);
  if (!original) throw notFound();
  if (original.kind === "reversal") throw badInput("A correction can't be corrected again.");
  const result = await tenant.sql(
    `INSERT INTO payments (id, shop_id, source_module, source_id, kind, effect_paise, method, reverses_id, local_date, created_by, created_at)
     SELECT ?2, ?1, ?3, ?4, 'reversal', -p.effect_paise, p.method, p.id, ?6, ?7, ?8 FROM payments p
     WHERE p.shop_id = ?1 AND p.id = ?5 AND ${NET} - p.effect_paise >= 0
     ON CONFLICT DO NOTHING`,
    input.id, input.source.module, input.source.id, input.paymentId, input.localDate, input.userId, Date.now(),
  ).run();
  if (result.meta.changes > 0) return;
  const already = await tenant.first("SELECT id FROM payments WHERE shop_id = ?1 AND reverses_id = ?2", input.paymentId);
  if (!already) throw badInput("Undo the refund first, then this payment.");
}

export function paymentsFor(tenant: TenantDb, source: PaymentSource): Promise<PaymentEntry[]> {
  return tenant.all<PaymentEntry>(
    `SELECT p.id, p.kind, p.effect_paise AS effectPaise, p.method, p.reverses_id AS reversesId, p.created_at AS createdAt, u.name AS createdBy
     FROM payments p JOIN users u ON u.id = p.created_by WHERE p.shop_id = ?1 AND p.source_module = ?2 AND p.source_id = ?3 ORDER BY p.created_at, p.id`,
    source.module, source.id);
}
