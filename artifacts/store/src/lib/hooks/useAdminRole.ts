import { createContext, useContext, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export type AdminUserRole = "admin" | "staff" | "courier" | "customer" | null;

export interface AdminRoleState {
  role: AdminUserRole;
  userId: string | null;
  isAdmin: boolean;
  isStaff: boolean;
  loading: boolean;
}

export interface AdminRoleContextValue {
  role: AdminUserRole;
  userId: string | null;
  loading: boolean;
}

export const AdminRoleContext = createContext<AdminRoleContextValue | null>(null);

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

  const effectiveRole = ctx !== null ? ctx.role : role;
  const effectiveUserId = ctx !== null ? ctx.userId : userId;
  const effectiveLoading = ctx !== null ? ctx.loading : loading;

  return {
    role: effectiveRole,
    userId: effectiveUserId,
    isAdmin: effectiveRole === "admin",
    isStaff: effectiveRole === "staff",
    loading: effectiveLoading,
  };
}
