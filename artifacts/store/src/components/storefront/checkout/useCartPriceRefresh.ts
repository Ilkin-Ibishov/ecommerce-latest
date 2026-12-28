import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { useCart } from "@/lib/cart/context";
import { cartItemKey } from "@/lib/cart/validation";

/**
 * Once per checkout visit, brings cart prices and quantities up to date with the server and drops lines it no longer
 * sells. `onRemoved` is called when at least one line was dropped, so the shopper is told (#785).
 */
export function useCartPriceRefresh(onRemoved: () => void) {
  const { items, removeItem, setPrice, updateQty } = useCart();
  // M5: read the latest items via ref.
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [priceRefreshed, setPriceRefreshed] = useState(false);
  useEffect(() => {
    if (items.length === 0 || priceRefreshed) return;
    let cancelled = false;
    const productIds = [...new Set(items.map((i) => i.product_id))];
    apiFetch("/products/prices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_ids: productIds }),
    })
      .then((r) => r.ok ? r.json() : null)
      .then((priceMap) => {
        if (cancelled || !priceMap) return;
        let removed = 0;
        const drop = (key: string) => { removeItem(key); removed++; };
        for (const item of itemsRef.current) {
          const lineKey = cartItemKey(item);
          const server = priceMap[item.product_id];
          const vServer = item.variant_id && server?.variants ? server.variants[item.variant_id] : null;
          if (item.variant_id && (!server || !vServer)) {
            drop(lineKey);
            continue;
          }
          const serverPrice = Number(vServer ? vServer.price : server?.price);
          const serverAvail = vServer ? vServer.available : server?.available;
          if (!server || !Number.isFinite(serverPrice) || serverPrice <= 0) {
            drop(lineKey);
          } else if (serverAvail === null) {
            if (serverPrice !== item.price) setPrice(lineKey, serverPrice);
          } else {
            const serverStock = typeof serverAvail === "number" ? serverAvail : server.stock;
            if (serverStock <= 0) {
              drop(lineKey);
            } else {
              if (serverPrice !== item.price) setPrice(lineKey, serverPrice);
              if (item.quantity > serverStock) updateQty(lineKey, serverStock);
            }
          }
        }
        setPriceRefreshed(true);
        if (removed > 0) onRemoved();
      })
      .catch(() => { /* non-blocking — checkout still works with local prices */ });
    return () => { cancelled = true; };
  }, [items.length, priceRefreshed]);
}
