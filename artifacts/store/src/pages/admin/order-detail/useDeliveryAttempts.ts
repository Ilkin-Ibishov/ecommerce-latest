import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { deskErrorText } from "./constants";

export interface DeliveryAttempt {
  attempt_no: number;
  reason: string;
  note: string | null;
  next_delivery_date: string | null;
  created_at: string;
}

export interface FailedCancel {
  fault: "customer" | "shop";
  paid_by_transfer?: number;
  kept_fee?: number;
  refund_due?: number;
  created_at: string;
}

interface AttemptsState {
  max_attempts: number;
  attempts: DeliveryAttempt[];
  failed_cancel: FailedCancel | null;
}

/** #496: an order's failed attempts, and the three steps on them; each step reloads the order after it. */
export function useDeliveryAttempts(orderId: string, status: string, enabled: boolean, onChanged: () => void) {
  const { t } = useI18n();
  const [data, setData] = useState<AttemptsState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      const r = await adminJson<Partial<AttemptsState> | null>(apiUrl(`/admin/orders/${orderId}/attempts`));
      setData({
        max_attempts: typeof r?.max_attempts === "number" ? r.max_attempts : 3,
        attempts: Array.isArray(r?.attempts) ? r.attempts : [],
        failed_cancel: r?.failed_cancel ?? null,
      });
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [orderId, enabled]);

  useEffect(() => {
    void load();
  }, [load, status]);

  const post = async (path: string, body: object): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/orders/${orderId}/${path}`), { method: "POST", body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(deskErrorText(t, json));
        return false;
      }
      await load();
      onChanged();
      return true;
    } catch {
      setError(t("Admin.Common.networkError"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return { data, loadFailed, reload: load, busy, error, post };
}
