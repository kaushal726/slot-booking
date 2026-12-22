/** Roles for the people who run the SaaS. Separate from a venue's own owner and staff. */
export type TeamRole = "manager" | "viewer";
export type AdminRole = "main" | TeamRole;

const VIEWER = ["venues.view"] as const;
const MANAGER = [...VIEWER, "venues.create", "venues.pause", "plans.record"] as const;
const MAIN = [...MANAGER, "team.manage"] as const;
export type AdminPermission = (typeof MAIN)[number];

const BY_ROLE: Record<AdminRole, readonly AdminPermission[]> = { main: MAIN, manager: MANAGER, viewer: VIEWER };
export const adminCan = (role: AdminRole, permission: AdminPermission): boolean => BY_ROLE[role].includes(permission);
