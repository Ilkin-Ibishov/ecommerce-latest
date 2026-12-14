import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { cashErrorKey, cashGet } from "./cash-api";

/** One of the owner's cash lists (closes, movements, hand-overs, courier debts), reloaded after each act. */
export function useCashList<Row>(path: string, refreshKey = 0) {
  const { t } = useI18n();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    setLoading(true);
    setError(null);
    cashGet<{ items: Row[] }>(path)
      .then((r) => setRows(r.items))
      .catch((e: unknown) => setError(t(cashErrorKey(e))))
      .finally(() => setLoading(false));
  }, [path, t]);
  // refreshKey: another list's act changed this one (a reopened hand-over moves the courier's debt).
  useEffect(reload, [reload, refreshKey]);
  return { rows, loading, error, reload };
}
