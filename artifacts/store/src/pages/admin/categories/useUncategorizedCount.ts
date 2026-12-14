import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { countProductsAndCategoryLinks } from "@/lib/queries/admin-reads";

/**
 * S12c: how many products have no category ("N məhsulun kateqoriyası yoxdur", design note §2). A product has at
 * most one link since S12b, so it is the product count minus the link count. Null while loading or on error.
 */
export function useUncategorizedCount(reloadKey: unknown): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    countProductsAndCategoryLinks(createClient())
      .then(([products, links]) => {
        if (!live) return;
        if (products.error || links.error || products.count == null || links.count == null) setCount(null);
        else setCount(Math.max(0, products.count - links.count));
      })
      .catch(() => { if (live) setCount(null); });
    return () => { live = false; };
  }, [reloadKey]);
  return count;
}
