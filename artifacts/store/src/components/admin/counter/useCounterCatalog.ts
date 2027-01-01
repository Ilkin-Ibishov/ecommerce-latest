import { useCallback, useEffect, useRef, useState } from "react";
import type { CounterCatalog } from "@workspace/api-client-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";

/**
 * The till's catalogue for the left menu (TILL-1). It loads after the page is drawn, so the scan box never waits for it,
 * and again on `reload`; the older answer stays on screen meanwhile. null: not loaded yet, or the load failed. Then the
 * till has no menu and sells as before. `settled`: the first read has answered, with a catalogue or not.
 */
export function useCounterCatalog() {
  const [catalog, setCatalog] = useState<CounterCatalog | null>(null);
  const [settled, setSettled] = useState(false);
  // Only the newest request may write: an older answer arriving late must not replace a newer one.
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const id = ++latest.current;
    try {
      const res = await adminFetch(apiUrl("/admin/counter/catalog"));
      if (!res.ok) return;
      const body = (await res.json()) as Partial<CounterCatalog>;
      if (id !== latest.current || !Array.isArray(body.categories) || !Array.isArray(body.products)) return;
      setCatalog({ categories: body.categories, products: body.products });
    } catch {
      // The till sells without the menu.
    } finally {
      setSettled(true);
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { catalog, settled, reload };
}
