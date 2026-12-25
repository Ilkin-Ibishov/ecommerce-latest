import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import {
  initialDeliveryWindow,
  validateDeliveryWindow,
  type DeliveryWindowInput,
  type OrderSchedule,
} from "@/lib/delivery-time";

export interface WindowSnapshot {
  promised_from?: string | null;
  promised_to?: string | null;
  delivery_time_choice?: string | null;
  delivery_slot_start?: string | null;
  delivery_slot_end?: string | null;
}

export interface WindowChangeRow {
  id: string;
  changed_by: string | null;
  changed_by_name: string | null;
  old_value: WindowSnapshot | null;
  new_value: WindowSnapshot | null;
  changed_at: string;
}

/** #614: loads agreed-window history (with actor names) and saves edits via PATCH /admin/orders/:id/delivery-window. */
export function useOrderWindow(order: OrderSchedule & { id: string }, onSaved: () => void) {
  const { t } = useI18n();
  const [form, setForm] = useState<DeliveryWindowInput>(() => initialDeliveryWindow(order));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<WindowChangeRow[]>([]);

  const reset = useCallback(() => {
    setForm(initialDeliveryWindow(order));
    setError(null);
  }, [order.delivery_time_choice, order.promised_from, order.delivery_slot_start, order.delivery_slot_end]);

  // Names come from the API: a team member may read only their own users row (#614).
  const loadHistory = useCallback(async () => {
    try {
      const res = await adminFetch(apiUrl(`/admin/orders/${order.id}/delivery-window/history`));
      if (!res.ok) {
        setHistory([]);
        return;
      }
      const body = (await res.json()) as { items?: WindowChangeRow[] };
      setHistory(body.items ?? []);
    } catch {
      setHistory([]);
    }
  }, [order.id]);

  useEffect(() => {
    reset();
    void loadHistory();
  }, [reset, loadHistory]);

  const save = async (): Promise<boolean> => {
    if (validateDeliveryWindow(form)) {
      setError(t("DeliveryTime.agreedWindowInvalid"));
      return false;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/orders/${order.id}/delivery-window`), {
        method: "PATCH",
        body: JSON.stringify({
          date: form.date,
          start: form.start || null,
          end: form.end || null,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(
          body.error === "delivery_window_closed"
            ? t("DeliveryTime.agreedWindowClosed")
            : body.error === "invalid_delivery_window"
              ? t("DeliveryTime.agreedWindowInvalid")
              : t("DeliveryTime.agreedWindowFailed"),
        );
        return false;
      }
      onSaved();
      await loadHistory();
      return true;
    } catch {
      setError(t("DeliveryTime.agreedWindowFailed"));
      return false;
    } finally {
      setSaving(false);
    }
  };

  return { form, setForm, saving, error, history, reset, save };
}
