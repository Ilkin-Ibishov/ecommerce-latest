import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { createClient } from "@/lib/supabase/client";
import { selectTitleSearchFallback, selectProductImagesBySlugs } from "@/lib/queries/storefront-reads";
import { useI18n } from "@/lib/i18n/context";
import { ProductGrid } from "@/components/storefront/ProductGrid";
import { cn } from "@/lib/utils";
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
  title: string;
  description?: string;
  image: string | null;
  rank?: number;
}

interface CategoryMatch {
  id: string;
  slug: string;
  title: string;
}

export default function SearchPage({ locale }: { locale: string }) {
  const search = useSearch();
  const q = new URLSearchParams(search).get("q") ?? "";
  const [results, setResults] = useState<SearchResult[]>([]);
  const [categories, setCategories] = useState<CategoryMatch[]>([]);
  const [loading, setLoading] = useState(false);
  const { t } = useI18n();
  const [recent, setRecent] = useState<string[]>([]);
  const showSkeleton = useDelayedFlag(loading);

  useEffect(() => { setRecent(q.trim() ? rememberSearch(q) : readRecentSearches()); }, [q]);

  useEffect(() => {
    if (!q.trim()) { setResults([]); setCategories([]); return; }
    setLoading(true);
    const supabase = createClient();

    // Fetch category matches via API
    apiFetch(`/search/suggest?q=${encodeURIComponent(q)}&locale=${locale}`)
      .then((r) => r.json())
      .then((data) => setCategories(data.categories ?? []))
      .catch(() => setCategories([]));

    // Try FTS RPC first, fallback to ilike
    (supabase as any).rpc("search_products", { query_text: q, lang_code: locale })
      .then(({ data, error }: any) => {
        if (error || !data) {
          // Fallback: basic ilike search
          return selectTitleSearchFallback(supabase, locale, q)
            .then(({ data: fallbackData }: any) => {
              const mapped = (fallbackData ?? [])
                .map((pt: any) => ({
                  id: pt.products?.id,
                  slug: pt.products?.slug,
                  price: pt.products?.price,
                  title: pt.title,
                  description: pt.description,
                  image: pt.products?.product_images?.[0]?.url ?? null,
                }))
                .filter((p: SearchResult) => Number.isFinite(Number(p.price)) && Number(p.price) > 0);
              setResults(mapped);
              setLoading(false);
            });
        }
        // FTS RPC returns { id, title, description, price, slug, rank }
        const validRows = (data ?? []).filter((r: any) => Number.isFinite(Number(r.price)) && Number(r.price) > 0);
        const slugs = validRows.map((r: any) => r.slug);
        if (!slugs.length) { setResults([]); setLoading(false); return; }
        return selectProductImagesBySlugs(supabase, slugs)
          .then(({ data: imgData }: any) => {
            const imgMap = new Map((imgData ?? []).map((p: any) => [
              p.slug,
              p.product_images?.sort((a: any, b: any) => a.sort_order - b.sort_order)?.[0]?.url ?? null,
            ]));
            const enriched = validRows.map((r: any) => ({
              ...r,
              image: imgMap.get(r.slug) ?? null,
            }));
            setResults(enriched);
            setLoading(false);
          });
      })
      .catch(() => { setResults([]); setLoading(false); });
  }, [q, locale]);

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
      <SearchField locale={locale} initial={q} className="max-w-[640px]" />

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
          </div>
        ) : (
          <ProductGrid
            products={results.map((product) => ({
              id: product.id ?? product.slug,
              slug: product.slug,
              title: product.title,
              price: product.price,
              image: product.image,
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
