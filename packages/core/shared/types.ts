import type { AdminRole, TeamRole } from "./adminAccess.ts";
import type { Role, SubscriptionStatus } from "./access.ts";

export type PaymentMethod = "cash" | "upi" | "card";
export type PaymentKind = "payment" | "refund" | "reversal";

/** A venue as the public list shows it. */
export interface VenueListing { name: string; slug: string; address: string }

export interface PaymentEntry {
  id: string;
  kind: PaymentKind;
  effectPaise: number;
  method: PaymentMethod;
  reversesId: string | null;
  createdAt: number;
  createdBy: string;
}

export interface AuthConfig { googleClientId: string; turnstileSiteKey: string; devLogin: boolean }
export interface ShopSummary { id: string; name: string; slug: string; role: Role; status: SubscriptionStatus }
export interface Me { user: { name: string; email: string }; shops: ShopSummary[] }

export interface Account {
  shop: { id: string; name: string; slug: string; phone: string; address: string; about: string; timezone: string };
  role: Role;
  plan: { name: string; pricePaise: number };
  status: SubscriptionStatus;
  paidUntil: number;
}

export interface Member { id: string; email: string; name: string | null; role: Role; joined: boolean }
export interface Customer { id: string; name: string; phone: string }
export interface AuditEntry { id: string; actor: string; action: string; detail: string; createdAt: number }

export interface ProductInfo { id: string; name: string; url: string }
export interface AdminMe { user: { name: string; email: string }; role: AdminRole }
export interface AdminMember { id: string; email: string; name: string | null; role: TeamRole }
export interface PlatformShop {
  id: string; product: string; name: string; slug: string; phone: string; ownerEmail: string | null;
  status: SubscriptionStatus; paidUntil: number; createdAt: number;
}
