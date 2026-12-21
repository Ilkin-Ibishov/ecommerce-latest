import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n/context";
import { getHoldQueue, ordersLeftShort, shortOrderLabel, type OnHandChange } from "@/lib/queries/order-hold-queue";

const QUEUE_WAIT_MS = 4000;

/**
 * The open orders that taking a single-variant product's on hand down by `delta` leaves without stock. A read that
 * fails or takes longer than 4 s gives no list, so the save is never held up by the warning.
 */
export async function ordersLeftShortByProduct(productId: string, delta: number): Promise<string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), QUEUE_WAIT_MS);
    });
    const rows = await Promise.race([getHoldQueue(createClient(), { productId }), timeout]);
    const variants = [...new Set(rows.map((r) => r.variant_id))];
    return ordersLeftShort(rows, variants.map((variant_id) => ({ variant_id, delta })));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * #441: the open orders that a planned stock change (a stocktake posting, a till sale taking reserved units) leaves
 * without stock, oldest first. A failed read gives no list: the warning helps, it never blocks the change.
 */
export function useOrdersLeftShort(changes: OnHandChange[]): string[] {
  const [orders, setOrders] = useState<string[]>([]);
  const key = changes
    .filter((c) => (c.delta ?? 0) < 0 || (c.holdUnitsTaken ?? 0) > 0)
    .map((c) => `${c.variant_id}:${c.delta ?? ""}:${c.holdUnitsTaken ?? ""}`)
    .sort()
    .join("|");
  useEffect(() => {
    let live = true;
    const wanted: OnHandChange[] = key
      ? key.split("|").map((part) => {
          const [variant_id, delta, taken] = part.split(":");
          return { variant_id, delta: delta ? Number(delta) : undefined, holdUnitsTaken: taken ? Number(taken) : undefined };
        })
      : [];
    if (wanted.length === 0) {
      setOrders([]);
      return;
    }
    Promise.resolve()
      .then(() => getHoldQueue(createClient(), { variantIds: wanted.map((c) => c.variant_id) }))
      .then((rows) => live && setOrders(ordersLeftShort(rows, wanted)))
      .catch(() => live && setOrders([]));
    return () => {
      live = false;
    };
  }, [key]);
  return orders;
}

/** "After this change these orders are short: #1A2B3C4D, #5E6F7A8B." Nothing when no order is left short. */
export function OrdersLeftShortText({ orderIds, className, id }: { orderIds: string[]; className?: string; id?: string }) {
  const { t } = useI18n();
  if (orderIds.length === 0) return null;
  return (
    <p id={id} className={className} data-testid="orders-left-short">
      {ordersLeftShortMessage(t, orderIds)}
    </p>
  );
}

export function ordersLeftShortMessage(t: (key: string) => string, orderIds: string[]): string {
  return t("Admin.OrderDesk.ordersLeftShort").replace("{orders}", orderIds.map(shortOrderLabel).join(", "));
}
