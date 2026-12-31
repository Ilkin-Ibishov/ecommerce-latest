import { useCallback } from "react";
import { useAdminQuery } from "@/lib/hooks/useAdminQuery";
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
const KEY = ["admin", "counter", "favorites"];

export function useCounterFavorites() {
  const { query, client } = useAdminQuery<CounterFavorite[]>({
    queryKey: KEY,
    queryFn: async () => {
      const res = await adminFetch(apiUrl(PATH));
      // The till sells without the section.
      if (!res.ok) throw new Error(`favorites ${res.status}`);
      return ((await res.json()) as CounterFavorites).items;
    },
  });
  const items = query.data ?? null;
  // The first read has answered, with a list or an error (#872: the till's menu column waits for it).
  const settled = !query.isPending;
  const { refetch } = query;

  const change = useCallback(async (path: string, init: RequestInit) => {
    try {
      client.setQueryData(KEY, (await adminJson<CounterFavorites>(apiUrl(path), init)).items);
    } catch (err) {
      // The usual reason is a list someone else has changed meanwhile: show the real one beside the message.
      await refetch();
      throw err;
    }
  }, [client, refetch]);
  const add = useCallback((productId: string) => change(PATH, { method: "POST", body: JSON.stringify({ product_id: productId }) }), [change]);
  const remove = useCallback((productId: string) => change(`${PATH}/${productId}`, { method: "DELETE" }), [change]);
  return { items, settled, add, remove };
}
