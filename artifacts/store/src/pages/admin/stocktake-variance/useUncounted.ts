import { useCallback, useEffect, useState } from "react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { readStockError, type StockErrorItem } from "@/lib/stock-items-error";
import type { UncountedState } from "./uncounted";

/** Loads a full count's "0 sayılacaq" list (GET /admin/stocktakes/:id/uncounted) while it is a draft. */
export function useUncounted(id: string, enabled: boolean, loadFailed: string) {
  const [state, setState] = useState<UncountedState>({ items: [], loading: false, error: null, confirmed: false });

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setState({ items: [], loading: true, error: null, confirmed: false });
    adminJson<unknown>(apiUrl(`/admin/stocktakes/${id}/uncounted`))
      .then((body) => {
        if (alive) setState({ items: readStockError(body).items, loading: false, error: null, confirmed: false });
      })
      .catch(() => {
        if (alive) setState({ items: [], loading: false, error: loadFailed, confirmed: false });
      });
    return () => {
      alive = false;
    };
  }, [id, enabled, loadFailed]);

  const setConfirmed = useCallback((confirmed: boolean) => setState((s) => ({ ...s, confirmed })), []);
  /** The list changed before posting (ST082): show the new one and ask for the tick again. */
  const replaceItems = useCallback(
    (items: StockErrorItem[]) => setState({ items, loading: false, error: null, confirmed: false }),
    [],
  );
  return { state, setConfirmed, replaceItems };
}
