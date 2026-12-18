import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";

/** Units that really reached the customer, per order line (order_item_id), as /admin/returns/source reports them. */
export type DeliveredByItem = Record<string, number>;

export function deliveredByItem(raw: unknown): DeliveredByItem {
  const lines = (raw as { lines?: unknown } | null)?.lines;
  const out: DeliveredByItem = {};
  for (const l of Array.isArray(lines) ? (lines as Record<string, unknown>[]) : []) {
    const delivered = Number(l.delivered);
    if (typeof l.order_item_id === "string" && Number.isFinite(delivered)) out[l.order_item_id] = delivered;
  }
  return out;
}

/** What a line is worth for the units that stayed with the customer (the server's rule: line total x kept / ordered). */
export function keptAmount(lineTotal: number, quantity: number, delivered: number): number {
  return quantity > 0 ? Math.round((lineTotal * delivered * 100) / quantity) / 100 : lineTotal;
}

/**
 * A delivered order's refused units. Units come back as "out" courier events on any cancel after dispatch too, so
 * this reads only a delivered order. It reads again whenever the status changes (saved as delivered, with refusals).
 * A failed read shows nothing extra: the order page still works.
 */
export function useDeliveredByItem(orderId: string, status: string | undefined): DeliveredByItem | null {
  const [byItem, setByItem] = useState<DeliveredByItem | null>(null);
  useEffect(() => {
    if (status !== "delivered") { setByItem(null); return; }
    let live = true;
    adminJson<unknown>(`${apiUrl("/admin/returns/source")}?order_id=${orderId}`)
      .then((raw) => { if (live) setByItem(deliveredByItem(raw)); })
      .catch(() => { if (live) setByItem(null); });
    return () => { live = false; };
  }, [orderId, status]);
  return byItem;
}
