import { DAY_MS } from "./time.ts";

export type Role = "owner" | "staff";

const STAFF_PERMISSIONS = ["shop.view", "bookings.view", "bookings.manage", "payments.take", "customers.view"] as const;
const OWNER_PERMISSIONS = [...STAFF_PERMISSIONS, "payments.correct", "price.override", "reports.view", "setup.manage", "members.manage", "audit.view", "data.export"] as const;
export type Permission = (typeof OWNER_PERMISSIONS)[number];

export function can(role: Role, permission: Permission): boolean {
  return ((role === "owner" ? OWNER_PERMISSIONS : STAFF_PERMISSIONS) as readonly Permission[]).includes(permission);
}

export const GRACE_DAYS = 5;
export type SubscriptionStatus = "active" | "grace" | "expired" | "suspended";

/** Worked out from dates on every request, so nothing depends on a scheduled job having run. */
export function subscriptionStatus(paidUntil: number, suspendedAt: number | null, now: number): SubscriptionStatus {
  if (suspendedAt !== null) return "suspended";
  if (now < paidUntil) return "active";
  return now < paidUntil + GRACE_DAYS * DAY_MS ? "grace" : "expired";
}

/** The admin adds only a Gmail and a plan. The venue exists for players once its owner has filled in its details. */
export const needsSetUp = (shop: { phone: string }) => shop.phone === "";

export const isUsable = (status: SubscriptionStatus) => status === "active" || status === "grace";
