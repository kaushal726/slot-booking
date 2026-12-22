import { createContext, useContext } from "react";
import type { AdminPermission } from "../../shared/adminAccess.ts";
import type { AdminMe } from "../../shared/types.ts";

export interface AdminValue { me: AdminMe; signOut: () => Promise<void>; can: (permission: AdminPermission) => boolean }
export const AdminContext = createContext<AdminValue | null>(null);

export function useAdmin(): AdminValue {
  const value = useContext(AdminContext);
  if (!value) throw new Error("AdminContext is missing");
  return value;
}
