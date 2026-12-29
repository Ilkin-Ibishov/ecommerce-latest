import { useCallback, useEffect, useState } from "react";
import type { CounterFavorite, CounterFavorites } from "@workspace/api-client-react";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { formatAzn } from "@/lib/format-money";

/** The database holds the same limit (ST098, supabase/migrations/20261222100000_counter_favorites.sql). */
export const FAVORITES_MAX = 5;
const PATH = "/admin/counter/favorites";

/** "10.00 AZN", or "139.00–145.00 AZN" when the variants differ in price. */
export function favoritePrice(f: Pick<CounterFavorite, "price_min" | "price_max">): string {
  return f.price_min === f.price_max ? formatAzn(f.price_min) : `${f.price_min.toFixed(2)}–${formatAzn(f.price_max)}`;
}

// The till's favourites (#578). null: not loaded yet, or the load failed. Then the till shows nothing about
// favourites, because "the list is empty" would be a wrong statement.
export function useCounterFavorites() {
  const [items, setItems] = useState<CounterFavorite[] | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await adminFetch(apiUrl(PATH));
      if (res.ok) setItems(((await res.json()) as CounterFavorites).items);
    } catch {
      // The till sells without the section.
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const change = useCallback(async (path: string, init: RequestInit) => {
    try {
      setItems((await adminJson<CounterFavorites>(apiUrl(path), init)).items);
    } catch (err) {
      // The usual reason is a list someone else has changed meanwhile: show the real one beside the message.
      await load();
      throw err;
    }
  }, [load]);
  const add = useCallback((productId: string) => change(PATH, { method: "POST", body: JSON.stringify({ product_id: productId }) }), [change]);
  const remove = useCallback((productId: string) => change(`${PATH}/${productId}`, { method: "DELETE" }), [change]);
  return { items, add, remove };
}
