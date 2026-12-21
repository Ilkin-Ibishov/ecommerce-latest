import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { readErrorText } from "@/lib/supabase/read-error";
import { selectCategoryTitles, selectInventoryProductsPage } from "@/lib/queries/admin-reads";
import { adminFetch } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { getTranslatedField } from "@/lib/utils";
import type { InventoryProduct } from "./types";

export function useInventoryData(t: (key: string) => string, locale: string) {
  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [categoryNameMap, setCategoryNameMap] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [lowStockProductIds, setLowStockProductIds] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = async () => {
    setLoadError(null);
    setLoading(true);

    try {
      const supabase = createClient();
      const prods: any[] = [];
      let prodOffset = 0;
      for (;;) {
        const { data: chunk, error: prodsError, paged } = await selectInventoryProductsPage(supabase, prodOffset);

        if (prodsError) {
          setLoadError(readErrorText(prodsError, t("Admin.Common.networkError")));
          setLoading(false);
          return;
        }
        const rows = chunk ?? [];
        prods.push(...rows);
        if (!paged || rows.length < 1000) break;
        prodOffset += 1000;
      }

      const availRes = await adminFetch(apiUrl("/admin/inventory/availability"));
      if (!availRes.ok) {
        const errBody = await availRes.json().catch(() => ({}));
        setLoadError(errBody.error || t("Admin.Common.networkError"));
        setLoading(false);
        return;
      }
      const availData = await availRes.json();
      const availRows: Array<{
        product_id: string;
        price?: number | string | null;
        on_hand: number;
        reserved_quantity: number;
        available_quantity: number | null;
        deficit_quantity: number;
      }> = availData.rows ?? [];

      const lowRes = await adminFetch(apiUrl("/admin/inventory/signals/low-stock"));
      if (!lowRes.ok) {
        const errBody = await lowRes.json().catch(() => ({}));
        setLoadError(errBody.error || t("Admin.Common.networkError"));
        setLoading(false);
        return;
      }
      const lowData = await lowRes.json();
      setLowStockProductIds(
        new Set(
          (lowData.variants ?? [])
            .filter((v: { product_id?: string; status?: string }) => v.status !== "out" && typeof v.product_id === "string")
            .map((v: { product_id: string }) => v.product_id),
        ),
      );

      const catMap = new Map<string, string>();
      try {
        const { data: cats } = await selectCategoryTitles(supabase, "id");
        if (Array.isArray(cats)) {
          for (const cat of cats as Array<{ id: string; slug?: string; category_translations?: Array<Record<string, unknown>> }>) {
            catMap.set(cat.id, getTranslatedField(cat.category_translations, locale, "title", cat.slug ?? cat.id));
          }
        }
      } catch {
        // Non-blocking fallback when category metadata is unavailable
      }
      setCategoryNameMap(catMap);

      const availMap = new Map<string, { on_hand: number; retail_value: number | null; variant_count: number; reserved_quantity: number; available_quantity: number | null; deficit_quantity: number }>();
      for (const row of availRows) {
        const cur = availMap.get(row.product_id) ?? { on_hand: 0, retail_value: 0, variant_count: 0, reserved_quantity: 0, available_quantity: 0, deficit_quantity: 0 };
        const rowOnHand = Number(row.on_hand ?? 0);
        cur.on_hand += rowOnHand;
        if (row.price === undefined || row.price === null || cur.retail_value === null) {
          cur.retail_value = null;
        } else {
          cur.retail_value += Number(row.price) * rowOnHand;
        }
        cur.variant_count += 1;
        cur.reserved_quantity += Number(row.reserved_quantity ?? 0);
        if (row.available_quantity === null || cur.available_quantity === null) {
          cur.available_quantity = null;
        } else {
          cur.available_quantity += Number(row.available_quantity ?? 0);
        }
        cur.deficit_quantity += Number(row.deficit_quantity ?? 0);
        availMap.set(row.product_id, cur);
      }

      const mapped: InventoryProduct[] = (prods ?? []).map((p) => {
        const av = availMap.get(p.id);
        const onHand = av ? av.on_hand : 0;
        const variantCount = av ? av.variant_count : 0;
        const reserved = av ? av.reserved_quantity : 0;
        const available = av ? av.available_quantity : 0;
        const deficit = av ? av.deficit_quantity : 0;
        const productPrice = Number(p.price);
        const retailValue = av && av.retail_value !== null ? av.retail_value : productPrice * onHand;

        return {
          id: p.id,
          slug: p.slug,
          sku: p.sku ?? null,
          price: productPrice,
          retailValue,
          stock: onHand,
          on_hand: onHand,
          variant_count: variantCount,
          reserved_quantity: reserved,
          available_quantity: available,
          deficit_quantity: deficit,
          brand: p.brand ?? null,
          title: getTranslatedField(p.product_translations, locale, "title", t("Admin.Inventory.unknownProduct")),
          allTitles: (p.product_translations ?? []).map((tr: { title?: string }) => (tr.title ?? "").toLowerCase()).join(" "),
          image: [...(p.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0]?.url ?? null,
          categoryIds: (p.product_categories ?? []).map((pc: { category_id: string }) => pc.category_id),
        };
      });

      setProducts(mapped);
      setLoading(false);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t("Admin.Common.networkError"));
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  return { products, setProducts, categoryNameMap, loading, loadError, lowStockProductIds, loadData };
}
