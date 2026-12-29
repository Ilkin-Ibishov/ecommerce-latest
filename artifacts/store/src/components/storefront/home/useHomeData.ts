import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { createClient } from "@/lib/supabase/client";
import { fetchPublicCategories, buildMenu } from "@/lib/queries/public-categories";
import { selectHomeShelf, selectDealOfTheDay, fetchListingSummary } from "@/lib/queries/storefront-reads";
import type { BrandEntry } from "./BrandStrip";

// Kept for a minute, so going back to the home page shows it at once instead of a skeleton.
const CACHE = { staleTime: 60_000, retry: false } as const;
const NONE: never[] = [];

/**
 * The home page's reads: featured and on-sale shelves, deal of the day, up to 12 menu categories,
 * and live availability folded into each product's stock.
 */
export function useHomeData(configured: boolean) {
  const shelves = useQuery({
    ...CACHE,
    queryKey: ["storefront", "home-shelves"],
    enabled: configured,
    queryFn: async () => {
      const supabase = createClient();
      const [featRes, saleRes] = await Promise.all([
        selectHomeShelf(supabase, "is_featured"),
        selectHomeShelf(supabase, "is_on_sale"),
      ]);
      // Thrown, so a failed read is not kept as an empty shelf.
      const error = featRes.error ?? saleRes.error;
      if (error) throw error;
      return { featured: featRes.data ?? [], onSale: saleRes.data ?? [] };
    },
  });
  // Its own read: a failed one hides only the deal block.
  const deal = useQuery({
    ...CACHE,
    queryKey: ["storefront", "home-deal"],
    enabled: configured,
    queryFn: async () => {
      const res = await selectDealOfTheDay(createClient());
      if (res.error) throw res.error;
      return res.data ?? null;
    },
  });
  const categories = useQuery({
    ...CACHE,
    queryKey: ["storefront", "home-categories"],
    enabled: configured,
    queryFn: async () => buildMenu(await fetchPublicCategories()).slice(0, 12),
  });

  const data = shelves.data;
  const dealRow = deal.data ?? null;
  const ids: string[] = data
    ? [...data.featured, ...data.onSale, ...(dealRow ? [dealRow] : [])].map((p: any) => p.id)
    : NONE;
  // Shelves render at once; stock and "from" prices follow.
  const summary = useQuery({
    ...CACHE,
    queryKey: ["storefront", "listing-summary", ids],
    enabled: ids.length > 0,
    queryFn: () => fetchListingSummary(createClient(), ids),
  });

  const enriched = useMemo(() => {
    const enrich = (p: any) => {
      if (!summary.data) return p;
      const sum = summary.data.get(p.id);
      const avail = sum ? sum.available : p.stock;
      return { ...p, stock: avail, availableStock: avail, variantCount: sum?.variantCount ?? 0, fromPrice: sum?.fromPrice };
    };
    const featured: any[] = data?.featured.map(enrich) ?? NONE;
    const onSale: any[] = data?.onSale.map(enrich) ?? NONE;
    const dealOfDay: any = dealRow ? enrich(dealRow) : null;
    return { featured, onSale, dealOfDay };
  }, [data, dealRow, summary.data]);

  const loading = configured && (shelves.isPending || deal.isPending || categories.isPending);
  return { ...enriched, categories: categories.data ?? NONE, loading };
}

/** Brand banner: public GET /brands; brand_banner_enabled defaults to true; any error hides the strip. */
export function useBrandBanner() {
  const query = useQuery({
    ...CACHE,
    queryKey: ["storefront", "brands"],
    queryFn: async () => {
      const res = await apiFetch("/brands");
      if (!res.ok) throw new Error("Failed to fetch brands");
      return res.json();
    },
  });
  // brand_banner_enabled defaults to true if missing; on error the section hides (req 5.7).
  const enabled = query.data?.brand_banner_enabled;
  const brands: BrandEntry[] = query.data?.data ?? NONE;
  return {
    brands,
    bannerEnabled: !query.isError && (enabled === undefined || enabled === null || enabled === "true"),
    brandsLoaded: !query.isPending,
  };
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
  const query = useQuery({
    ...CACHE,
    queryKey: ["storefront", "banners"],
    queryFn: async (): Promise<HomeBanner[]> => {
      const res = await apiFetch("/banners");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    },
  });
  return query.data ?? NONE;
}
