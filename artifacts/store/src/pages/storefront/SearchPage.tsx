import { usePageTitle } from "@/lib/usePageTitle";
import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { createClient } from "@/lib/supabase/client";
import {
  selectTitleSearchFallback,
  selectProductImagesBySlugs,
  fetchListingSummary,
  selectHomeShelf,
} from "@/lib/queries/storefront-reads";
import { summarizeAvailability } from "@/lib/storefront/option-choice";
import { useI18n } from "@/lib/i18n/context";
import { ProductGrid, type ProductCardData } from "@/components/storefront/ProductGrid";
import { cn, getTranslatedField } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { SearchField } from "@/components/storefront/browse/SearchField";
import { RecentSearches } from "@/components/storefront/browse/RecentSearches";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChip, chipClass } from "@/components/storefront/browse/FilterChip";
import { clearRecentSearches, readRecentSearches, rememberSearch } from "@/components/storefront/browse/recent-searches";

import { dButtonVariants } from "@/components/ui/button";
import { D_CONTAINER } from "@/lib/design/d-classes";
import { fill } from "@/lib/i18n/fill";
interface SearchResult {
  id: string;
  slug: string;
  price: number;
  original_price?: number | null;
  title: string;
  description?: string;
  image: string | null;
  is_on_sale?: boolean;
  is_deal_of_day?: boolean;
  stock?: number | null;
  available_quantity?: number | null;
  availableStock?: number | null;
  brand?: string | null;
  variantCount?: number | null;
  fromPrice?: number | null;
  rank?: number;
}

interface CategoryMatch {
  id: string;
  slug: string;
  title: string;
}

function firstSortedImageUrl(images?: Array<{ url?: string; sort_order?: number }> | null): string | null {
  if (!images || images.length === 0) return null;
  return [...images].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))[0]?.url ?? null;
}

export default function SearchPage({ locale }: { locale: string }) {
  const search = useSearch();
  const q = new URLSearchParams(search).get("q") ?? "";
  const [results, setResults] = useState<SearchResult[]>([]);
  const [popular, setPopular] = useState<ProductCardData[]>([]);
  const [categories, setCategories] = useState<CategoryMatch[]>([]);
  const [loading, setLoading] = useState(false);
  const { t } = useI18n();
  usePageTitle(locale, t("MobileBottomNav.search"), true);
  const [recent, setRecent] = useState<string[]>([]);
  const showSkeleton = useDelayedFlag(loading);

  useEffect(() => { setRecent(q.trim() ? rememberSearch(q) : readRecentSearches()); }, [q]);

  useEffect(() => {
    if (!q.trim()) { setResults([]); setCategories([]); setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    const supabase = createClient();

    // Fetch category matches (and #707 fuzzy product fallback if search_products finds nothing) via API.
    const suggestPromise = apiFetch(`/search/suggest?q=${encodeURIComponent(q)}&locale=${locale}&limit=24`)
      .then((r) => r.json())
      .catch(() => ({ products: [], categories: [] }));

    suggestPromise.then((data) => {
      if (!cancelled) setCategories(data.categories ?? []);
    });

    // Try FTS RPC first, fallback to ilike
    (supabase as any).rpc("search_products", { query_text: q, lang_code: locale })
      .then(async ({ data, error }: any) => {
        if (cancelled) return;
        if (error || !data) {
          // Fallback: basic ilike search
          const { data: fallbackData } = await selectTitleSearchFallback(supabase, locale, q);
          if (cancelled) return;
          const mapped: SearchResult[] = (fallbackData ?? [])
            // #658: a title of a hidden or archived product is not a result (RLS leaves its product out for visitors).
            .filter((pt: any) => pt.products && (pt.products.status ?? "active") === "active")
            .map((pt: any) => ({
              id: pt.products?.id,
              slug: pt.products?.slug,
              price: pt.products?.price,
              original_price: pt.products?.original_price ?? null,
              title: pt.title,
              description: pt.description,
              image: firstSortedImageUrl(pt.products?.product_images),
              is_on_sale: pt.products?.is_on_sale ?? false,
              is_deal_of_day: pt.products?.is_deal_of_day ?? false,
              stock: pt.products?.stock ?? null,
              brand: pt.products?.brand ?? null,
            }))
            .filter((p: SearchResult) => p.id && Number.isFinite(Number(p.price)) && Number(p.price) > 0);
          const summary = await fetchListingSummary(supabase, mapped.map((p) => p.id)).catch(() => summarizeAvailability([]));
          if (cancelled) return;
          setResults(mapped.map((p) => {
            const sum = summary.get(p.id);
            const avail = sum ? sum.available : p.stock;
            return { ...p, stock: avail, availableStock: avail, available_quantity: avail, variantCount: sum?.variantCount ?? 0, fromPrice: sum?.fromPrice };
          }));
          setLoading(false);
          return;
        }
        // FTS RPC returns { id, title, description, price, slug, rank }.
        // #707: when search_products returns 0 rows, reuse the in-flight suggest response for fuzzy matches.
        let validRows = (data ?? []).filter((r: any) => Number.isFinite(Number(r.price)) && Number(r.price) > 0);
        if (!validRows.length) {
          const suggested = await suggestPromise;
          if (cancelled) return;
          validRows = (suggested.products ?? []).filter((r: any) => Number.isFinite(Number(r.price)) && Number(r.price) > 0);
        }
        const slugs = validRows.map((r: any) => r.slug);
        if (!slugs.length) { setResults([]); setLoading(false); return; }
        const { data: detailsData } = await selectProductImagesBySlugs(supabase, slugs);
        if (cancelled) return;
        const detailsMap = new Map<string, any>((detailsData ?? []).map((p: any) => [p.slug, p]));
        const productIds = validRows.map((r: any) => r.id ?? detailsMap.get(r.slug)?.id).filter(Boolean);
        const summary = await fetchListingSummary(supabase, productIds).catch(() => summarizeAvailability([]));
        if (cancelled) return;
        const enriched = validRows.map((r: any) => {
          const detail = detailsMap.get(r.slug);
          const pid = r.id ?? detail?.id;
          const sum = summary.get(pid);
          const avail = sum ? sum.available : detail?.stock;
          return {
            ...r,
            id: pid,
            original_price: detail?.original_price ?? null,
            is_on_sale: detail?.is_on_sale ?? false,
            is_deal_of_day: detail?.is_deal_of_day ?? false,
            brand: detail?.brand ?? null,
            stock: avail,
            availableStock: avail,
            available_quantity: avail,
            variantCount: sum?.variantCount ?? 0,
            fromPrice: sum?.fromPrice,
            image: firstSortedImageUrl(detail?.product_images),
          };
        });
        setResults(enriched);
        setLoading(false);
      })
      .catch(() => { if (!cancelled) { setResults([]); setLoading(false); } });

    return () => { cancelled = true; };
  }, [q, locale]);

  useEffect(() => {
    if (!q.trim() || loading || results.length > 0 || popular.length > 0) return;
    let cancelled = false;
    const supabase = createClient();
    async function loadPopular() {
      try {
        const { data } = await selectHomeShelf(supabase, "is_featured");
        if (cancelled) return;
        const top4 = (data ?? []).slice(0, 4);
        if (top4.length === 0) return;
        const summary = await fetchListingSummary(supabase, top4.map((p: any) => p.id));
        if (cancelled) return;
        setPopular(
          top4.map((p: any) => {
            const sum = summary.get(p.id);
            const avail = sum ? sum.available : p.stock;
            return {
              id: p.id,
              slug: p.slug,
              title: getTranslatedField(p.product_translations, locale, "title", t("StoreBrowse.product.fallbackTitle")),
              price: p.price,
              original_price: p.original_price,
              image: firstSortedImageUrl(p.product_images),
              is_on_sale: p.is_on_sale,
              is_deal_of_day: p.is_deal_of_day,
              stock: avail,
              availableStock: avail,
              available_quantity: avail,
              brand: p.brand,
              variantCount: sum?.variantCount ?? 0,
              fromPrice: sum?.fromPrice,
            };
          }),
        );
      } catch {
        // Non-blocking: omit popular shelf if fetch fails
      }
    }
    loadPopular();
    return () => { cancelled = true; };
  }, [q, loading, results.length, popular.length, locale, t]);

  const clearRecent = () => { clearRecentSearches(); setRecent([]); };
  const others = recent.filter((term) => term.toLowerCase() !== q.trim().toLowerCase());

  if (!q.trim()) return (
    <div className={cn(D_CONTAINER, "pt-6 pb-20 md:pt-10")}>
      <div className="mx-auto flex max-w-[640px] flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h1 className="d-rise text-[28px] font-semibold leading-[1.1] tracking-[-0.03em] md:text-[36px]">{t("StoreBrowse.search.emptyTitle")}</h1>
          <p className="text-[15px] text-muted-foreground">{t("StoreBrowse.search.emptyBody")}</p>
        </div>
        <SearchField locale={locale} initial="" autoFocus />
        <RecentSearches locale={locale} items={recent} onClear={clearRecent} />
        <div className="flex flex-wrap gap-2">
          <Link href={`/${locale}/categories`} className={chipClass(false)}>{t("StoreBrowse.search.browseCategories")}</Link>
          <Link href={`/${locale}/products`} className={chipClass(false)}>{t("StoreBrowse.search.browseAll")}</Link>
        </div>
      </div>
    </div>
  );

  return (
    <div className={cn(D_CONTAINER, "pt-5 pb-20 md:pt-8")}>
      <SearchField locale={locale} initial={q} className="max-w-[640px] md:hidden" />

      <header className="mt-8 flex flex-col gap-1.5 md:mt-10">
        <h1 aria-live="polite" className="text-2xl font-semibold leading-tight tracking-[-0.02em] md:text-[32px]">
          {loading ? fill(t("StoreBrowse.search.searchingTitle"), { q }) : fill(t("StoreBrowse.search.resultsTitle"), { q, count: results.length })}
        </h1>
        <p className="text-[15px] text-muted-foreground">{t("StoreBrowse.search.searchedIn")}</p>
      </header>

      {!loading && (results.length > 0 || categories.length > 0) && (
        <nav aria-label={t("SearchSuggestions.categories")}
          className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
          {results.length > 0 && (
            <span aria-current="page" className={chipClass(true)}>{fill(t("StoreBrowse.search.all"), { count: results.length })}</span>
          )}
          {categories.map((cat) => (
            <FilterChip key={cat.id} href={`/${locale}/categories/${cat.slug}`}>{cat.title}</FilterChip>
          ))}
        </nav>
      )}

      <div className="mt-6 md:mt-8" aria-busy={loading}>
        {loading ? (
          showSkeleton ? <ProductGrid products={[]} loading={true} locale={locale} /> : <div className="min-h-[40vh]" />
        ) : results.length === 0 ? (
          <div className="flex flex-col gap-8">
            <EmptyState variant="muted" align="start" title={t("StoreBrowse.search.noResultsTitle")} message={t("StoreBrowse.search.noResultsBody")}>
              <Link href={`/${locale}/categories`} className={dButtonVariants({ variant: "outline", size: "touch" })}>{t("StoreBrowse.search.browseCategories")}</Link>
              <Link href={`/${locale}/products`} className={dButtonVariants({ variant: "outline", size: "touch" })}>{t("Search.browseAll")}</Link>
            </EmptyState>
            <RecentSearches locale={locale} items={others} onClear={clearRecent} className="max-w-[640px]" />
            {popular.length > 0 && (
              <section aria-labelledby="search-popular" className="flex flex-col gap-5">
                <h2 id="search-popular" className="text-lg font-semibold tracking-tight md:text-xl">
                  {t("HomePage.sections.featured")}
                </h2>
                <ProductGrid
                  products={popular}
                  loading={false}
                  locale={locale}
                  headingLevel={3}
                  columns={4}
                />
              </section>
            )}
          </div>
        ) : (
          <ProductGrid
            products={results.map((product) => ({
              id: product.id ?? product.slug,
              slug: product.slug,
              title: product.title,
              price: product.price,
              original_price: product.original_price,
              image: product.image,
              is_on_sale: product.is_on_sale,
              is_deal_of_day: product.is_deal_of_day,
              stock: product.stock,
              availableStock: product.availableStock,
              available_quantity: product.available_quantity,
              brand: product.brand,
              variantCount: product.variantCount,
              fromPrice: product.fromPrice,
            }))}
            loading={false}
            locale={locale}
            headingLevel={2}
          />
        )}
      </div>
    </div>
  );
}
