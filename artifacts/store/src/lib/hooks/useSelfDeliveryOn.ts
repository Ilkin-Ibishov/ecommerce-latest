import { useEffect, useState } from "react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";

/**
 * #494: whether the owner and sellers may carry orders (GET /admin/self-delivery). The owner's setting when set;
 * unset, on only in a store with no courier (Q-10). False while it loads or when the read fails.
 */
export function useSelfDeliveryOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let cancelled = false;
    // Promise.resolve: a screen test may stub adminJson with a bare function that returns nothing.
    Promise.resolve()
      .then(() => adminJson<{ enabled?: boolean }>(apiUrl("/admin/self-delivery")))
      .then((r) => { if (!cancelled) setOn(r?.enabled === true); })
      .catch(() => { if (!cancelled) setOn(false); });
    return () => { cancelled = true; };
  }, []);
  return on;
}
