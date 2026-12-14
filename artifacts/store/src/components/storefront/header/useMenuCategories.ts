import { useEffect, useState } from "react";
import { buildMenu, fetchPublicCategories, type MenuCategory } from "@/lib/queries/public-categories";

/**
 * Main categories for the menu drawer, read once, the first time the drawer opens (same public
 * `/categories` read the home page and the categories page use). Empty on failure.
 */
export function useMenuCategories(enabled: boolean): { categories: MenuCategory[]; loading: boolean } {
  const [categories, setCategories] = useState<MenuCategory[] | null>(null);

  useEffect(() => {
    if (!enabled || categories !== null) return;
    let cancelled = false;
    fetchPublicCategories()
      .then((rows) => {
        if (!cancelled) setCategories(buildMenu(rows));
      })
      .catch(() => {
        if (!cancelled) setCategories([]);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, categories]);

  return { categories: categories ?? [], loading: enabled && categories === null };
}
