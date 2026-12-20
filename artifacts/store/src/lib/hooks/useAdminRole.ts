import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { NO_ACCESS, legacyAccess, type AdminAccess } from "@/lib/admin-access";
import { roleState, type AdminRoleState, type AdminUserRole } from "@/lib/admin-role-state";

export { roleState };
export type { AdminRoleState, AdminUserRole };

export interface AdminRoleContextValue {
  access: AdminAccess;
  userId: string | null;
  loading: boolean;
}

export const AdminRoleContext = createContext<AdminRoleContextValue | null>(null);

/** Outside the admin layout (no context) the role is read from users.role, as before, and gated the legacy way. */
export function useAdminRole(): AdminRoleState {
  const ctx = useContext(AdminRoleContext);
  const [role, setRole] = useState<AdminUserRole>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (ctx !== null) return;
    let isMounted = true;
    const supabase = createClient();

    async function loadRole() {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          if (isMounted) {
            setRole(null);
            setUserId(null);
            setLoading(false);
          }
          return;
        }

        if (isMounted) {
          setUserId(user.id ?? null);
        }

        let resolvedRole: AdminUserRole = null;
        try {
          const { data } = await supabase
            .from("users")
            .select("role")
            .eq("id", user.id)
            .single();
          resolvedRole = (data?.role as AdminUserRole) ?? null;
        } catch {
          resolvedRole = null;
        }

        if (isMounted) {
          setRole(resolvedRole);
          setLoading(false);
        }
      } catch {
        if (isMounted) {
          setRole(null);
          setUserId(null);
          setLoading(false);
        }
      }
    }

    loadRole();

    return () => {
      isMounted = false;
    };
  }, [ctx]);

  return useMemo(() => {
    if (ctx !== null) return roleState(ctx.access, ctx.userId, ctx.loading);
    const access = role === "admin" || role === "staff" ? legacyAccess(role) : NO_ACCESS;
    return { ...roleState(access, userId, loading), role };
  }, [ctx, role, userId, loading]);
}
