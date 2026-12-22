import { newId } from "../../../packages/core/server/ids.ts";
import type { TenantDb } from "../../../packages/core/server/tenantDb.ts";
import type { DayHours, PriceRule } from "../shared/rules.ts";
import type { Resource, Setup } from "../shared/types.ts";

const DEFAULT_HOURS: DayHours[] = Array.from({ length: 7 }, () => ({ open: 6 * 60, close: 23 * 60, closed: false }));

export const createSettings = (tenant: TenantDb) => [
  tenant.sql("INSERT INTO bk_settings (shop_id, hours) VALUES (?1, ?2)", JSON.stringify(DEFAULT_HOURS)),
];

export async function loadSetup(tenant: TenantDb): Promise<Setup> {
  const [settings, resources] = await Promise.all([
    tenant.first<{ slotMinutes: number; holdMinutes: number; daysAhead: number; publicEnabled: number; hours: string; priceRules: string }>(
      `SELECT slot_minutes AS slotMinutes, hold_minutes AS holdMinutes, days_ahead AS daysAhead, public_enabled AS publicEnabled, hours, price_rules AS priceRules
       FROM bk_settings WHERE shop_id = ?1`),
    tenant.all<{ id: string; name: string; ratePaise: number; active: number; spaceIds: string }>(
      `SELECT r.id, r.name, r.rate_paise AS ratePaise, r.active, json_group_array(s.space_id) AS spaceIds
       FROM bk_resources r JOIN bk_resource_spaces s ON s.shop_id = r.shop_id AND s.resource_id = r.id WHERE r.shop_id = ?1 GROUP BY r.id ORDER BY r.sort, r.name`),
  ]);
  if (!settings) throw new Error("Shop has no booking settings");
  return {
    slotMinutes: settings.slotMinutes,
    holdMinutes: settings.holdMinutes,
    daysAhead: settings.daysAhead,
    publicEnabled: settings.publicEnabled === 1,
    hours: JSON.parse(settings.hours) as DayHours[],
    priceRules: JSON.parse(settings.priceRules) as PriceRule[],
    resources: resources.map((row): Resource => ({ ...row, active: row.active === 1, spaceIds: JSON.parse(row.spaceIds) as string[] })),
  };
}

interface NewResource { name: string; ratePaise: number }

/** `halves` makes three bookable resources on two spaces: the full ground, and each half. */
export function addResourceStatements(tenant: TenantDb, sort: number, input: NewResource & { halves: { names: [string, string]; ratePaise: number } | null }): D1PreparedStatement[] {
  const spaces = input.halves ? [newId(), newId()] : [newId()];
  const resources = [{ name: input.name, ratePaise: input.ratePaise, spaces }];
  if (input.halves) for (const [index, name] of input.halves.names.entries()) resources.push({ name, ratePaise: input.halves.ratePaise, spaces: spaces.slice(index, index + 1) });
  const statements = spaces.map((id) => tenant.sql("INSERT INTO bk_spaces (shop_id, id) VALUES (?1, ?2)", id));
  for (const [index, resource] of resources.entries()) {
    const id = newId();
    statements.push(tenant.sql("INSERT INTO bk_resources (shop_id, id, name, rate_paise, sort) VALUES (?1, ?2, ?3, ?4, ?5)", id, resource.name, resource.ratePaise, sort + index));
    for (const space of resource.spaces) statements.push(tenant.sql("INSERT INTO bk_resource_spaces (shop_id, resource_id, space_id) VALUES (?1, ?2, ?3)", id, space));
  }
  return statements;
}
