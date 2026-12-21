import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n/context";
import { getHoldQueue, ordersLeftShort, shortOrderLabel, type OnHandChange } from "@/lib/queries/order-hold-queue";

const QUEUE_WAIT_MS = 4000;

/**
 * #441: the open orders that setting a single-variant product's on hand to `target` leaves without stock, against
 * the on hand the database holds now (the product list may show an older figure). A read that fails or takes longer
 * than 4 s gives no list, so the save is never held up by the warning.
 */
export async function ordersLeftShortByProduct(productId: string, target: number): Promise<string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), QUEUE_WAIT_MS);
    });
    const rows = await Promise.race([getHoldQueue(createClient(), { productId }), timeout]);
    const variants = [...new Set(rows.map((r) => r.variant_id))];
    return ordersLeftShort(rows, variants.map((variant_id) => ({ variant_id, target })));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export type OrdersLeftShortState = { orders: string[]; status: "idle" | "loading" | "ready" | "failed" };

/**
 * #441: the open orders that a planned stock drop (a stocktake posting, a till sale) leaves without stock, oldest
 * first. While a new change is being checked the old list is cleared, and a failed read says so (`failed`): the
 * warning helps, it never blocks the change.
 */
export function useOrdersLeftShort(changes: OnHandChange[]): OrdersLeftShortState {
  const [state, setState] = useState<OrdersLeftShortState>({ orders: [], status: "idle" });
  const key = changes
    .filter((c) => (c.delta ?? 0) < 0)
    .map((c) => `${c.variant_id}:${c.delta}`)
    .sort()
    .join("|");
  useEffect(() => {
    let live = true;
    const wanted: OnHandChange[] = key
      ? key.split("|").map((part) => {
          const [variant_id, delta] = part.split(":");
          return { variant_id, delta: Number(delta) };
        })
      : [];
    if (wanted.length === 0) {
      setState({ orders: [], status: "idle" });
      return;
    }
    setState({ orders: [], status: "loading" });
    Promise.resolve()
      .then(() => getHoldQueue(createClient(), { variantIds: wanted.map((c) => c.variant_id) }))
      .then((rows) => live && setState({ orders: ordersLeftShort(rows, wanted), status: "ready" }))
      .catch(() => live && setState({ orders: [], status: "failed" }));
    return () => {
      live = false;
    };
  }, [key]);
  return state;
}

/** "After this, stock will not fully cover these orders: #1A2B3C4D, #5E6F7A8B." Nothing when none is left short. */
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
