import { useEffect, useRef, useState } from "react";
import { adminFetch } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import type { DeadStockVariant, Filter } from "./types";

/** Fetches dead stock signals while the `not_selling` filter is active. */
export function useDeadStock(filter: Filter, t: (key: string) => string) {
  const tRef = useRef(t);
  tRef.current = t;
  const [deadStockVariants, setDeadStockVariants] = useState<DeadStockVariant[]>([]);
  const [deadStockLoading, setDeadStockLoading] = useState(false);
  const [notSellingDays, setNotSellingDays] = useState<number | null>(null);
  const [totalDeadCapital, setTotalDeadCapital] = useState<number | null>(null);
  const [deadStockError, setDeadStockError] = useState<string | null>(null);

  useEffect(() => {
    if (filter !== "not_selling") return;
    let active = true;
    setDeadStockLoading(true);
    setDeadStockError(null);
    const query = notSellingDays !== null ? `?days=${notSellingDays}` : "";
    adminFetch(apiUrl(`/admin/inventory/signals/dead-stock${query}`))
      .then(async (res) => {
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody.error || `Request failed (${res.status})`);
        }
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        setDeadStockVariants(data.variants ?? []);
        setTotalDeadCapital(typeof data.total_dead_capital === "number" ? data.total_dead_capital : null);
        if (notSellingDays === null && typeof data.days === "number") {
          setNotSellingDays(data.days);
        }
      })
      .catch((err) => {
        if (active) {
          setDeadStockVariants([]);
          setDeadStockError(err instanceof Error ? err.message : tRef.current("Admin.Common.networkError"));
        }
      })
      .finally(() => {
        if (active) setDeadStockLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filter, notSellingDays]);

  return {
    deadStockVariants, deadStockLoading, notSellingDays, setNotSellingDays,
    totalDeadCapital, deadStockError,
  };
}
