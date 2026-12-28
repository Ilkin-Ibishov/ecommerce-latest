import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { couponItems } from "./coupon-items";
import type { CartItem } from "./validation";

/** The body of a refused coupon check, as `couponErrorText` reads it. */
export type CouponRefusal = { error?: unknown; code?: unknown; min_order_amount?: unknown } | null;

/** The cart a coupon's discount was worked out for: subtotal and every line with its quantity. */
export const couponCartKey = (subtotal: number, items: CartItem[]): string =>
  `${subtotal.toFixed(2)}|${items.map((i) => `${i.product_id}:${i.variant_id ?? ""}:${i.quantity}`).join(",")}`;

/**
 * #776: an applied coupon's discount holds only for the cart it was checked against. When the cart changes (or the
 * coupon came from `ilk_promo` in localStorage, checked for some earlier cart), the coupon is checked again with
 * `/coupons/validate`; until the answer comes the discount is not shown. A refusal clears the coupon with the
 * server's reason, so a stale amount is never displayed. `markChecked` is called after a manual apply.
 */
export function useCouponRecheck({ code, applied, subtotal, items, onFresh, onRefused }: {
  code: string;
  applied: boolean;
  subtotal: number;
  items: CartItem[];
  onFresh: (data: { discount_amount: number; description?: string }) => void;
  onRefused: (data: CouponRefusal) => void;
}): { fresh: boolean; markChecked: () => void } {
  const key = couponCartKey(subtotal, items);
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  const fresh = applied && checkedFor === key;
  const handlers = useRef({ onFresh, onRefused });
  handlers.current = { onFresh, onRefused };

  useEffect(() => {
    if (!applied || checkedFor === key || !code.trim() || items.length === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch("/coupons/validate", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: code.trim(), subtotal, items: couponItems(items) }),
        });
        const data = await res.json().catch(() => null) as CouponRefusal & { discount_amount: number; description?: string };
        if (cancelled) return;
        if (res.ok && data) { handlers.current.onFresh(data); setCheckedFor(key); } else if (!res.ok) handlers.current.onRefused(data);
      } catch { /* network: keep the coupon, the discount stays hidden until a check succeeds */ }
    })();
    return () => { cancelled = true; };
  }, [applied, checkedFor, key, code, subtotal, items]);

  const markChecked = useCallback(() => setCheckedFor(key), [key]);
  return { fresh, markChecked };
}
