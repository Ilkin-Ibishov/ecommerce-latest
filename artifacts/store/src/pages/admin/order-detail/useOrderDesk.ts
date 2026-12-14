import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import {
  getOrderCalls, getOrderMarks, getOrderTransfers,
  type OrderCallRow, type OrderMarkRow, type OrderTransferRow,
} from "@/lib/queries/order-desk";
import { makeApiError } from "./constants";

export type DeskResult = { ok: true; message: string } | { ok: false; message: string };

/**
 * S9 calls, transfers and marks of one order, and the three writes on them. After a write the desk reads
 * itself again and tells the page (a confirm moves the status, an answered call clears "confirm again").
 */
export function useOrderDesk(orderId: string, onOrderChanged: () => void) {
  const { t } = useI18n();
  const apiError = makeApiError(t);
  const [calls, setCalls] = useState<OrderCallRow[]>([]);
  const [transfers, setTransfers] = useState<OrderTransferRow[]>([]);
  const [mark, setMark] = useState<OrderMarkRow | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const client = createClient();
    try {
      const [c, tr, m] = await Promise.all([
        getOrderCalls(client, orderId),
        getOrderTransfers(client, orderId),
        getOrderMarks(client, [orderId]),
      ]);
      setCalls(c);
      setTransfers(tr);
      setMark(m.get(orderId));
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : t("Admin.Common.error"));
    }
  }, [orderId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (path: string, body: unknown, success: (data: Record<string, unknown>) => string): Promise<DeskResult> => {
    try {
      const res = await adminFetch(apiUrl(path), { method: "POST", body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) return { ok: false, message: apiError(data.error, t("Admin.Common.error")) };
      await load();
      onOrderChanged();
      return { ok: true, message: success(data) };
    } catch {
      return { ok: false, message: t("Admin.Common.networkError") };
    }
  };

  const logCall = (outcome: "answered" | "no_answer", note: string, confirm: boolean) =>
    send(`/admin/orders/${orderId}/calls`, { outcome, note: note.trim() || null, confirm }, (data) =>
      data.confirmed ? t("Admin.OrderDesk.orderConfirmed") : t("Admin.OrderDesk.callLogged"));

  const recordTransfer = (amount: number, note: string) =>
    send(`/admin/orders/${orderId}/transfers`, { amount, note: note.trim() || null }, () => t("Admin.OrderDesk.transferRecorded"));

  const voidTransfer = (transferId: string, reason: string) =>
    send(`/admin/orders/${orderId}/transfers/${transferId}/void`, { reason: reason.trim() }, () => t("Admin.OrderDesk.transferVoided"));

  return { calls, transfers, mark, loadError, reload: load, logCall, recordTransfer, voidTransfer };
}
