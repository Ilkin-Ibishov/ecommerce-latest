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

/**
 * The value of the refused units in qəpik, as public.courier_order_due takes it off: round(line_total * refused / quantity, 2).
 * Integer arithmetic, halves round up like Postgres numeric.
 */
export function refusedCents(lineTotal: number, quantity: number, delivered: number): number {
  const lineCents = Math.round(lineTotal * 100);
  const refused = quantity - delivered;
  if (quantity <= 0 || refused <= 0) return 0;
  return Math.floor((2 * lineCents * refused + quantity) / (2 * quantity));
}

/** What a line is worth for the units that stayed with the customer: the line total less the refused value. */
export function keptAmount(lineTotal: number, quantity: number, delivered: number): number {
  return (Math.round(lineTotal * 100) - refusedCents(lineTotal, quantity, delivered)) / 100;
}

/** The order total less the refused value of every line (null when nothing was refused). */
export function actualTotal(
  total: number,
  items: ReadonlyArray<{ id: string; line_total: unknown; quantity: unknown }>,
  delivered: DeliveredByItem | null | undefined,
): number | null {
  let refused = 0;
  for (const i of items) {
    const kept = delivered?.[i.id];
    if (kept !== undefined) refused += refusedCents(Number(i.line_total), Number(i.quantity), kept);
  }
  return refused > 0 ? (Math.round(total * 100) - refused) / 100 : null;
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
