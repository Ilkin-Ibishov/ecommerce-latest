import { useEffect, useState } from "react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";

/**
 * #493: whether the store uses the preparing step (GET /admin/preparing-step, owner and sellers). False while it
 * loads or when the read fails, so the step is offered only once the store is known to use it.
 */
export function usePreparingStep(enabled = true): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    // Promise.resolve: a screen test may stub adminJson with a bare function that returns nothing.
    Promise.resolve()
      .then(() => adminJson<{ enabled?: boolean }>(apiUrl("/admin/preparing-step")))
      .then((r) => { if (!cancelled) setOn(r?.enabled === true); })
      .catch(() => { if (!cancelled) setOn(false); });
    return () => { cancelled = true; };
  }, [enabled]);
  return on;
}
