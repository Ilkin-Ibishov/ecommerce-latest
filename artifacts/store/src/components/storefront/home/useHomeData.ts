import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { createClient } from "@/lib/supabase/client";
import { fetchPublicCategories, buildMenu } from "@/lib/queries/public-categories";
import { selectHomeShelf, selectDealOfTheDay, selectAvailabilityForProducts } from "@/lib/queries/storefront-reads";
import type { BrandEntry } from "./BrandStrip";

/**
 * The home page's reads, moved out of HomePage.tsx unchanged: featured and on-sale shelves, deal
 * of the day, up to 12 menu categories, and live availability folded into each product's stock.
 */
export function useHomeData(configured: boolean) {
  const [featured, setFeatured] = useState<any[]>([]);
  const [onSale, setOnSale] = useState<any[]>([]);
  const [dealOfDay, setDealOfDay] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!configured) { setLoading(false); return; }
    let cancelled = false;
    const supabase = createClient();
    async function load() {
      const [featRes, saleRes, dealRes, catRes] = await Promise.all([
        selectHomeShelf(supabase, "is_featured"),
        selectHomeShelf(supabase, "is_on_sale"),
        selectDealOfTheDay(supabase),
        fetchPublicCategories().then((rows) => buildMenu(rows).slice(0, 12)).catch(() => []),
      ]);
      if (cancelled) return;
      const featData = featRes.data ?? [];
      const saleData = saleRes.data ?? [];
      const dealData = dealRes.data ?? null;

      // Render shelves and hero spotlight immediately without waiting for secondary availability call
      setFeatured(featData);
      setOnSale(saleData);
      setDealOfDay(dealData);
      setCategories(catRes);
      setLoading(false);

      const allProductIds = [
        ...featData.map((p: any) => p.id),
        ...saleData.map((p: any) => p.id),
        ...(dealData ? [dealData.id] : []),
      ];

      if (allProductIds.length > 0) {
        const { data: availRows } = await selectAvailabilityForProducts(supabase, allProductIds);
        if (cancelled) return;

        const availMap = new Map<string, number | null>();
        for (const row of availRows ?? []) {
          const cur = availMap.get(row.product_id);
          if (row.available_quantity === null || cur === null) {
            availMap.set(row.product_id, null);
          } else {
            availMap.set(row.product_id, (cur ?? 0) + Number(row.available_quantity));
          }
        }

        const enrich = (list: any[]) =>
          list.map((p) => {
            const avail = availMap.has(p.id) ? availMap.get(p.id)! : p.stock;
            return {
              ...p,
              stock: avail,
              availableStock: avail,
            };
          });

        setFeatured(enrich(featData));
        setOnSale(enrich(saleData));
        setDealOfDay(dealData ? enrich([dealData])[0] : null);
      }
    }
    // A failed read shows the page without shelves rather than a loading skeleton that never ends.
    load().catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [configured]);

  return { featured, onSale, dealOfDay, categories, loading };
}

/** Brand banner: public GET /brands; brand_banner_enabled defaults to true; any error hides the strip. */
export function useBrandBanner() {
  const [brands, setBrands] = useState<BrandEntry[]>([]);
  const [bannerEnabled, setBannerEnabled] = useState(true);
  const [brandsLoaded, setBrandsLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function fetchBrands() {
      try {
        const res = await apiFetch("/brands");
        if (!res.ok) throw new Error("Failed to fetch brands");
        const json = await res.json();
        if (cancelled) return;
        setBrands(json.data ?? []);
        // brand_banner_enabled defaults to true if missing
        const enabled = json.brand_banner_enabled;
        setBannerEnabled(enabled === undefined || enabled === null ? true : enabled === "true");
      } catch {
        if (cancelled) return;
        // On error: hide section entirely (req 5.7)
        setBannerEnabled(false);
      } finally {
        if (!cancelled) setBrandsLoaded(true);
      }
    }
    fetchBrands();
    return () => { cancelled = true; };
  }, []);

  return { brands, bannerEnabled, brandsLoaded };
}

export interface HomeBanner {
  id: string;
  title: string;
  subtitle?: string;
  image_url?: string;
  cta_text?: string;
  cta_url?: string;
  sort_order: number;
}

/** Starts `/banners` immediately on HomePage mount so HeroCarousel does not wait on products/categories. */
export function useHomeBanners(): HomeBanner[] {
  const [banners, setBanners] = useState<HomeBanner[]>([]);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/banners")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data) => {
        if (!cancelled && Array.isArray(data) && data.length > 0) setBanners(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return banners;
}
