import { usePageTitle } from "@/lib/usePageTitle";
import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { SlidersHorizontal } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { selectInStockProductIds, buildProductsPageQuery, selectAvailabilityForProducts } from "@/lib/queries/storefront-reads";
import { fetchPublicCategories, buildMenu } from "@/lib/queries/public-categories";
import { ProductGrid } from "@/components/storefront/ProductGrid";
import { useI18n } from "@/lib/i18n/context";
import { cn, getTranslatedField } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { ListingHead } from "@/components/storefront/browse/ListingHead";
import { SortSheetButton, SortTabs } from "@/components/storefront/browse/SortControl";
import { ProductsFilters } from "@/components/storefront/browse/ProductsFilters";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { RemovableChip } from "@/components/storefront/browse/FilterChip";
import { EmptyState } from "@/components/ui/empty-state";
import { ListingPagination } from "@/components/storefront/browse/ListingPagination";

import { dButtonVariants } from "@/components/ui/button";
import { D_CONTAINER } from "@/lib/design/d-classes";
import { fill } from "@/lib/i18n/fill";
export default function ProductsPage({ locale }: { locale: string }) {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const { t } = useI18n();
  usePageTitle(locale, t("MobileBottomNav.products"));
  const params = new URLSearchParams(search);
  const sale = params.get("sale");
  const deal = params.get("deal");
  const page = Math.max(1, parseInt(params.get("page") ?? "1", 10));
  const sortParam = params.get("sort") ?? "sort_order";
  const brandParam = params.get("brand") ?? "";
  const inStockParam = params.get("instock") === "true";
  const priceMinParam = params.get("pmin") ?? "";
  const priceMaxParam = params.get("pmax") ?? "";
  const pageSize = 24;
  const offset = (page - 1) * pageSize;

  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filterOpen, setFilterOpen] = useState(false);
  const [priceMin, setPriceMin] = useState(priceMinParam);
  const [priceMax, setPriceMax] = useState(priceMaxParam);

  useEffect(() => {
    setPriceMin(priceMinParam);
    setPriceMax(priceMaxParam);
  }, [priceMinParam, priceMaxParam]);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/products/brands")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled || !json) return;
        const list = Array.isArray(json.brands)
          ? json.brands.filter((b: unknown): b is string => typeof b === "string" && b.trim().length > 0)
          : [];
        setBrands(list);
      })
      .catch(() => {
        // Non-blocking: leave brand filter empty on transient failure
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchPublicCategories()
      .then(buildMenu)
      .then((cats) => {
        if (!cancelled) setCategories(cats);
      })
      .catch(() => {
        // Non-blocking: leave category filter empty on transient failure
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    async function load() {
      setLoading(true);
      let inStockIds: string[] | null = null;
      if (inStockParam) {
        const { data: inStockAvail } = await selectInStockProductIds(supabase);
        if (cancelled) return;
        inStockIds = [...new Set<string>((inStockAvail ?? []).map((r: any) => r.product_id))];
      }
      const query = buildProductsPageQuery(supabase, {
        offset, pageSize, sale: sale === "true", deal: deal === "true",
        brand: brandParam ?? "", inStockIds,
        priceMin: priceMinParam ?? "", priceMax: priceMaxParam ?? "", sort: sortParam ?? "",
      });

      const { data, count: total } = await query;
      if (cancelled) return;
      if (data && data.length > 0) {
        const productIds = data.map((p: any) => p.id);
        const { data: availRows } = await selectAvailabilityForProducts(supabase, productIds);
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

        const enriched = data.map((p: any) => {
          const avail = availMap.has(p.id) ? availMap.get(p.id)! : p.stock;
          return {
            ...p,
            stock: avail,
            availableStock: avail,
            available_quantity: avail,
          };
        });
        setProducts(enriched);
      } else {
        setProducts([]);
      }
      setCount(total ?? 0);

      setLoading(false);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [sale, deal, page, sortParam, brandParam, inStockParam, priceMinParam, priceMaxParam]);

  const getTitle = (translations: any[] | null) =>
    getTranslatedField(translations, locale, "title", "Untitled");

  const totalPages = Math.ceil(count / pageSize);

  const buildUrl = (overrides: Record<string, string | null>) => {
    const p = new URLSearchParams(search);
    Object.entries(overrides).forEach(([k, v]) => {
      if (v === null) p.delete(k); else p.set(k, v);
    });
    p.delete("page");
    const qs = p.toString();
    return `/${locale}/products${qs ? `?${qs}` : ""}`;
  };

  const applyPriceFilter = () => {
    const p = new URLSearchParams(search);
    if (priceMin) p.set("pmin", priceMin); else p.delete("pmin");
    if (priceMax) p.set("pmax", priceMax); else p.delete("pmax");
    p.delete("page");
    setLocation(`/${locale}/products${p.toString() ? `?${p.toString()}` : ""}`);
  };

  const activeFilterCount = [
    brandParam,
    inStockParam ? "1" : "",
    priceMinParam || priceMaxParam ? "1" : "",
    sale === "true" ? "1" : "",
    deal === "true" ? "1" : "",
  ].filter(Boolean).length;


  const clearPrice = () => {
    setPriceMin(""); setPriceMax("");
    setLocation(buildUrl({ pmin: null, pmax: null }));
  };
  const pageHref = (n: number) => {
    const p = new URLSearchParams(search);
    p.set("page", String(n));
    return `/${locale}/products?${p.toString()}`;
  };
  const clearAllHref = buildUrl({ sale: null, deal: null, brand: null, instock: null, pmin: null, pmax: null });
  const showSkeleton = useDelayedFlag(loading && products.length === 0);
  const firstLoad = loading && products.length === 0 && count === 0;
  const title = brandParam ? brandParam
    : sale === "true" ? t("Products.discountedProducts")
    : deal === "true" ? t("Products.dealOfDay") : t("Products.allProducts");
  const priceLabel = priceMinParam && priceMaxParam ? `${priceMinParam}–${priceMaxParam} AZN`
    : priceMinParam ? fill(t("StoreBrowse.listing.priceFrom"), { amount: priceMinParam })
    : fill(t("StoreBrowse.listing.priceUpTo"), { amount: priceMaxParam });
  const removeLabel = (label: string) => fill(t("StoreBrowse.listing.removeFilter"), { label });

  const filters = (onPick?: () => void) => (
    <ProductsFilters
      locale={locale}
      buildUrl={buildUrl}
      sale={sale === "true"}
      deal={deal === "true"}
      inStock={inStockParam}
      brands={brands}
      brand={brandParam}
      categories={categories.map((cat: any) => ({ id: cat.id, slug: cat.slug, title: getTitle(cat.category_translations) }))}
      priceMin={priceMin}
      priceMax={priceMax}
      onPriceMin={setPriceMin}
      onPriceMax={setPriceMax}
      onApplyPrice={applyPriceFilter}
      onClearPrice={clearPrice}
      hasPrice={Boolean(priceMinParam || priceMaxParam)}
      onPick={onPick}
    />
  );

  return (
    <div className={cn(D_CONTAINER, "pt-6 pb-20 md:pt-8 lg:pt-10")}>
      <ListingHead
        title={title}
        count={firstLoad ? null : count}
        right={<SortTabs className="hidden md:block" value={sortParam} hrefFor={(s) => buildUrl({ sort: s })} />}
      />

      {/* Phone and tablet: filter (and, on phone, sort) open as bottom sheets. */}
      <div className="sticky top-14 z-20 -mx-4 mt-5 flex gap-2 border-b border-border bg-background/95 px-4 py-2.5 backdrop-blur-sm md:static md:mx-0 md:border-b-0 md:bg-transparent md:px-0 md:py-0 lg:hidden">
        <button
          type="button"
          onClick={() => setFilterOpen(true)}
          aria-haspopup="dialog"
          className={cn(dButtonVariants({ variant: "outline", size: "touch" }), "h-11 flex-1 px-3 text-sm font-semibold md:flex-none md:px-5")}
        >
          <SlidersHorizontal size={16} aria-hidden />
          {activeFilterCount > 0
            ? fill(t("StoreBrowse.listing.filterCount"), { count: activeFilterCount })
            : t("StoreBrowse.listing.filter")}
        </button>
        <SortSheetButton className="flex-1 md:hidden" value={sortParam} hrefFor={(s) => buildUrl({ sort: s })} />
      </div>

      {activeFilterCount > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {brandParam && <RemovableChip label={brandParam} removeLabel={removeLabel(brandParam)} href={buildUrl({ brand: null })} />}
          {sale === "true" && <RemovableChip label={t("Products.discounted")} removeLabel={removeLabel(t("Products.discounted"))} href={buildUrl({ sale: null })} />}
          {deal === "true" && <RemovableChip label={t("Products.dealOfDayFilter")} removeLabel={removeLabel(t("Products.dealOfDayFilter"))} href={buildUrl({ deal: null })} />}
          {inStockParam && <RemovableChip label={t("Products.inStock")} removeLabel={removeLabel(t("Products.inStock"))} href={buildUrl({ instock: null })} />}
          {(priceMinParam || priceMaxParam) && <RemovableChip label={priceLabel} removeLabel={removeLabel(priceLabel)} onRemove={clearPrice} />}
          <Link href={clearAllHref} className="d-link ml-1 flex h-9 items-center text-[13px] font-medium text-text-2 hover:text-foreground">
            {t("StoreBrowse.listing.clearAll")}
          </Link>
        </div>
      )}

      <div className="mt-6 items-start md:mt-8 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-10">
        <aside aria-label={t("StoreBrowse.listing.filtersTitle")} className="hidden lg:sticky lg:top-24 lg:block lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:pr-2">
          {filters()}
        </aside>

        <div aria-busy={loading} className="min-w-0">
          {products.length > 0 ? (
            <div className={cn("transition-opacity duration-[220ms]", loading && "opacity-50")}>
              <ProductGrid
                products={products.map((product: any) => ({
                  id: product.id,
                  slug: product.slug,
                  title: getTitle(product.product_translations),
                  price: product.price,
                  original_price: product.original_price,
                  image: product.product_images?.[0]?.url ?? null,
                  is_on_sale: product.is_on_sale,
                  is_deal_of_day: product.is_deal_of_day,
                  stock: product.stock,
                  availableStock: product.available_quantity,
                  available_quantity: product.available_quantity,
                  brand: product.brand,
                }))}
                loading={false}
                locale={locale}
                headingLevel={2}
                columns={3}
              />
              <ListingPagination page={page} totalPages={totalPages} count={count} pageSize={pageSize} hrefFor={pageHref} />
            </div>
          ) : loading ? (
            showSkeleton ? <ProductGrid products={[]} loading locale={locale} columns={3} /> : <div className="min-h-[50vh]" />
          ) : (
            <EmptyState variant="muted"
              title={activeFilterCount > 0 ? t("StoreBrowse.listing.emptyFilteredTitle") : t("Products.noProductsFound")}
              message={activeFilterCount > 0 ? t("StoreBrowse.listing.emptyFilteredBody") : undefined}
            >
              <Link href={`/${locale}/products`} className={dButtonVariants({ variant: "outline", size: "touch" })}>{t("Products.resetFilters")}</Link>
            </EmptyState>
          )}
        </div>
      </div>

      <BottomSheet
        open={filterOpen}
        onOpenChange={setFilterOpen}
        title={t("StoreBrowse.listing.filtersTitle")}
        headerAction={activeFilterCount > 0 ? (
          <Link href={clearAllHref} className="d-link mr-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
            {t("StoreBrowse.listing.clear")}
          </Link>
        ) : undefined}
        footer={
          <button type="button" onClick={() => setFilterOpen(false)} className={cn(dButtonVariants({ size: "touch" }), "h-14 w-full text-base")}>
            {loading ? t("StoreBrowse.listing.showResultsLoading") : fill(t("StoreBrowse.listing.showResults"), { count })}
          </button>
        }
      >
        {filters()}
      </BottomSheet>
    </div>
  );
}
