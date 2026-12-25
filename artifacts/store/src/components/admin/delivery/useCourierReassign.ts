import { useEffect, useRef, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { deskErrorText } from "@/pages/admin/order-detail/constants";

export interface Carrier { id: string; name: string | null; phone: string | null }
export interface MovableOrder {
  id: string;
  /** #715: the store's running order number, shown as "#1001". */
  order_number?: number | null;
  status: "ready_for_dispatch" | "shipped";
  customer_name: string;
  city: string | null;
  delivery_address: string;
  total_azn: number;
}

/** #498: the couriers, one courier's movable orders, and the move itself. */
export function useCourierReassign() {
  const { t } = useI18n();
  const [couriers, setCouriers] = useState<Carrier[]>([]);
  const [selfEnabled, setSelfEnabled] = useState(false);
  const [orders, setOrders] = useState<MovableOrder[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A quick switch of courier keeps only the answer for the one still chosen.
  const current = useRef("");

  useEffect(() => {
    adminJson<Carrier[]>(apiUrl("/admin/couriers")).then((r) => setCouriers(Array.isArray(r) ? r : [])).catch(() => setCouriers([]));
    adminJson<{ enabled: boolean }>(apiUrl("/admin/self-delivery")).then((r) => setSelfEnabled(r?.enabled === true)).catch(() => setSelfEnabled(false));
  }, []);

  const loadOrders = async (from: string): Promise<MovableOrder[]> => {
    current.current = from;
    setOrders(null);
    setError(null);
    if (!from) return [];
    try {
      const r = await adminJson<MovableOrder[]>(apiUrl(`/admin/couriers/${from}/orders`));
      const list = Array.isArray(r) ? r : [];
      if (current.current !== from) return [];
      setOrders(list);
      return list;
    } catch {
      setError(t("Admin.Common.error"));
      return [];
    }
  };

  const move = async (from: string, body: { to_user_id: string; order_ids: string[]; reason?: string }): Promise<number | null> => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/couriers/${from}/reassign`), { method: "POST", body: JSON.stringify(body) });
      const json = (await res.json().catch(() => ({}))) as { moved?: number };
      if (!res.ok) {
        setError(deskErrorText(t, json));
        return null;
      }
      return json.moved ?? 0;
    } catch {
      setError(t("Admin.Common.networkError"));
      return null;
    } finally {
      setBusy(false);
    }
  };

  return { couriers, selfEnabled, orders, busy, error, loadOrders, move };
}
