import { createContext, useContext, type ComponentType, type ReactNode } from "react";
import type { IconType } from "react-icons";
import { can, type Permission } from "../shared/access.ts";
import type { Account, AuthConfig, Me } from "../shared/types.ts";

export interface SiteIdentity {
  name: string;
  tagline: string;
  /** Says who may sign in here. */
  signInHint: string;
  icon: IconType;
}

/** Everything that makes one product look and read differently from another. */
export interface Brand extends SiteIdentity {
  sport: string;
  place: { one: string; many: string; example: string };
  /** A place can be sold whole or as two halves. */
  canSplit: boolean;
}

export interface NavItem { path: string; label: string; icon: IconType; permission: Permission; Count?: ComponentType }
export interface WebRoute { path: string; permission: Permission; element: ReactNode }
export interface WebModule {
  /** Bottom tabs on phones. */
  tabs: NavItem[];
  /** Listed under More on phones and in the sidebar on desktop. */
  more: NavItem[];
  /** Where a new owner goes after naming the venue. */
  setUpPath: string;
  routes: WebRoute[];
  publicRoutes: { path: string; element: ReactNode }[];
}

function required<T>(name: string) {
  const Context = createContext<T | null>(null);
  const use = (): T => {
    const value = useContext(Context);
    if (value === null) throw new Error(`${name} is missing`);
    return value;
  };
  return [Context, use] as const;
}

export const [BrandContext, useBrand] = required<Brand>("BrandContext");
export const [ConfigContext, useConfig] = required<AuthConfig>("ConfigContext");
export const [SessionContext, useSession] = required<{ me: Me; signOut: () => Promise<void> }>("SessionContext");

export interface ShopValue { account: Account; api: string; base: string; allowed: (permission: Permission) => boolean; reload: () => Promise<void> }
export const [ShopContext, useShop] = required<ShopValue>("ShopContext");

export const shopValue = (account: Account, reload: () => Promise<void>): ShopValue => ({
  account, reload, api: `/shops/${account.shop.id}`, base: `/s/${account.shop.id}`, allowed: (permission) => can(account.role, permission),
});
