import { useCallback, useEffect, useMemo, useState } from "react";
import type { StoreRole } from "@workspace/api-client-react";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { listStoreRoles, type TeamRefusal } from "@/lib/team/team-api";
import type { Actor } from "@/lib/team/team-rules";

/** #542: the store's roles (GET /admin/roles, with members), reloaded after every change on the Team screens. */
export function useStoreRoles(enabled = true) {
  const [roles, setRoles] = useState<StoreRole[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [refusal, setRefusal] = useState<TeamRefusal | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setLoading(true);
    void listStoreRoles().then((result) => {
      if (!live) return;
      if (result.ok) {
        setRoles(Array.isArray(result.data) ? result.data : []);
        setRefusal(null);
      } else setRefusal(result.refusal);
      setLoading(false);
    });
    return () => { live = false; };
  }, [enabled, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { roles, loading, refusal, reload };
}

/** The signed-in user as the §11.2 actor (memoised, so pickers and effects do not reset on every render). */
export function useTeamActor(): Actor {
  const { isOwner, userId, permissions } = useAdminRole();
  return useMemo(() => ({ isOwner, userId, permissions }), [isOwner, userId, permissions]);
}
