import { useEffect, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { apiFetch } from "@/lib/api-client";
import { ProductGrid } from "@/components/storefront/ProductGrid";
import { ProductSkeletonGrid } from "@/components/storefront/ProductSkeleton";
import { useI18n } from "@/lib/i18n/context";
import { useSettings } from "@/lib/settings/context";
import { useDocumentHead } from "@/lib/useDocumentHead";
import { cn, getTranslatedField } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { StorefrontBreadcrumb, resolveBreadcrumbPath, type BreadcrumbSegment } from "@/components/storefront/StorefrontBreadcrumb";
import { getCategoriesTree } from "@/lib/queries/categories";
import { createClient } from "@/lib/supabase/client";
import { withFromPrice } from "@/lib/queries/storefront-reads";
import { CategoryChips } from "@/components/storefront/category/CategoryChips";
import { ListingHead } from "@/components/storefront/browse/ListingHead";
import { SortSheetButton, SortTabs } from "@/components/storefront/browse/SortControl";
import { EmptyState } from "@/components/ui/empty-state";
import { ListingPagination } from "@/components/storefront/browse/ListingPagination";

import { dButtonVariants } from "@/components/ui/button";
import { D_CONTAINER } from "@/lib/design/d-classes";
import { Skeleton } from "@/components/ui/skeleton";
export default function CategoryPage({ locale, slug }: { locale: string; slug: string }) {
  const search = useSearch();
  const { t } = useI18n();
  const { getStoreName } = useSettings();
  const storeName = getStoreName(locale);
  const params = new URLSearchParams(search);
  const page = Math.max(1, parseInt(params.get("page") ?? "1", 10));
  const sortParam = params.get("sort") ?? "sort_order";
  const subParam = params.get("sub") || null;
  const [, navigate] = useLocation();
  const pageSize = 24;

  const [category, setCategory] = useState<any>(null);
  const [subcategories, setSubcategories] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [breadcrumbSegments, setBreadcrumbSegments] = useState<BreadcrumbSegment[]>([]);

  const categoryName = category
    ? getTranslatedField(category.category_translations, locale, "title", category.slug)
    : undefined;
  useDocumentHead({
    title: categoryName ? `${categoryName} — ${storeName}` : storeName,
    noindex: notFound,
  });

  useEffect(() => {
    // A newer slug, chip or page replaces this read; its late answer must not paint or redirect.
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        setNotFound(false);
        const subQuery = subParam ? `&sub=${encodeURIComponent(subParam)}` : "";
        const res = await apiFetch(`/categories/${encodeURIComponent(slug)}/products?page=${page}&limit=${pageSize}&sort=${encodeURIComponent(sortParam)}${subQuery}`);
        if (cancelled) return;
        if (res.status === 404 && subParam) {
          // A subcategory that was renamed, hidden or removed: show the whole category instead of "not found".
          const rest = new URLSearchParams(search);
          rest.delete("sub");
          rest.delete("page");
          const qs = rest.toString();
          navigate(`/${locale}/categories/${slug}${qs ? `?${qs}` : ""}`, { replace: true });
          return;
        }
        if (res.status === 404) { setNotFound(true); setLoading(false); return; }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (cancelled) return;
        // An old link: the API answered 301 and the browser followed it. Show the live link in the address bar.
        if (json.category?.slug && json.category.slug !== slug) {
          navigate(`/${locale}/categories/${json.category.slug}${search ? `?${search}` : ""}`, { replace: true });
          return;
        }
        setCategory(json.category);
        setSubcategories(json.subcategories ?? []);
        const listed = await withFromPrice(createClient(), json.products ?? []);
        if (cancelled) return;
        setProducts(listed);
        setCount(json.total ?? 0);

        // Resolve breadcrumb from category tree
        if (json.category?.id) {
          try {
            const supabase = createClient();
            const tree = await getCategoriesTree(supabase);
            if (cancelled) return;
            const path = resolveBreadcrumbPath(tree, json.category.id, locale);
            // Remove the last segment (current category) — it becomes currentLabel
            // Prefix remaining ancestors with locale
            const ancestors = path.slice(0, -1).map((seg) => ({
              ...seg,
              href: `/${locale}${seg.href}`,
            }));
            setBreadcrumbSegments(ancestors);
          } catch {
            // Graceful degradation: breadcrumb will show Home > Category only
            setBreadcrumbSegments([]);
          }
        }
      } catch (e) {
        console.error("[CategoryPage]", e);
      }
      if (!cancelled) setLoading(false);
    }
    load();
    return () => { cancelled = true; };
  }, [slug, page, sortParam, subParam]);

  const showSkeleton = useDelayedFlag(loading && !category);

  if (loading && !category) return (
    <div className={cn(D_CONTAINER, "pt-6 pb-20 md:pt-8 lg:pt-10")} aria-busy="true">
      {showSkeleton && (
        <>
          <div className="mb-8 flex flex-col gap-3">
            <Skeleton className="h-4 w-40 rounded-md" />
            <Skeleton className="h-10 w-64 rounded-lg" />
          </div>
          <ProductSkeletonGrid count={8} className="grid-cols-2 md:grid-cols-3 lg:grid-cols-4" />
        </>
      )}
    </div>
  );
  if (notFound) return (
    <div className={cn(D_CONTAINER, "py-16 md:py-24")}>
      <h1 className="sr-only">{t("CategoryPage.notFound")}</h1>
      <EmptyState variant="muted" title={t("CategoryPage.notFound")}>
        <Link href={`/${locale}/categories`} className={dButtonVariants({ variant: "outline", size: "touch" })}>{t("CategoryPage.backToCategories")}</Link>
      </EmptyState>
    </div>
  );

  const getTitle = (translations: any[]) =>
    getTranslatedField(translations, locale, "title", t("CategoryPage.untitled"));

  const catTitle = category ? getTitle(category.category_translations) : "";
  const totalPages = Math.ceil(count / pageSize);

  const buildUrl = (overrides: Record<string, string | null>) => {
    const p = new URLSearchParams(search);
    Object.entries(overrides).forEach(([k, v]) => {
      if (v === null) p.delete(k); else p.set(k, v);
    });
    p.delete("page");
    const qs = p.toString();
    return `/${locale}/categories/${slug}${qs ? `?${qs}` : ""}`;
  };

  const pageHref = (p: number) =>
    `/${locale}/categories/${slug}?page=${p}${sortParam !== "sort_order" ? `&sort=${sortParam}` : ""}${subParam ? `&sub=${encodeURIComponent(subParam)}` : ""}`;

  return (
    <div className={cn(D_CONTAINER, "pt-5 pb-20 md:pt-6 lg:pt-8")}>
      <ListingHead
        top={<StorefrontBreadcrumb segments={breadcrumbSegments} currentLabel={catTitle} />}
        title={catTitle}
        count={count}
        right={<SortTabs className="hidden md:block" value={sortParam} hrefFor={(s) => buildUrl({ sort: s })} />}
      />

      <div className="mt-5 flex flex-col gap-4 md:mt-6">
        <CategoryChips locale={locale} total={category?.product_count ?? count} subcategories={subcategories}
          activeSub={subParam} buildHref={(sub) => buildUrl({ sub })} />
        <SortSheetButton className="w-full md:hidden" value={sortParam} hrefFor={(s) => buildUrl({ sort: s })} />
      </div>

      <div aria-busy={loading} className={cn("mt-6 transition-opacity duration-[220ms] md:mt-8", loading && "opacity-50")}>
        {products.length === 0 ? (
          <EmptyState variant="muted" title={t("StoreBrowse.listing.emptyCategoryTitle")} message={t("StoreBrowse.listing.emptyCategoryBody")}>
            <Link href={`/${locale}/products`} className={dButtonVariants({ variant: "outline", size: "touch" })}>{t("CategoryPage.browseAll")}</Link>
          </EmptyState>
        ) : (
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
              brand: product.brand, fromPrice: product.fromPrice, variantCount: product.variantCount,
            }))}
            loading={false}
            locale={locale}
            headingLevel={2}
          />
        )}
        <ListingPagination page={page} totalPages={totalPages} count={count} pageSize={pageSize} hrefFor={pageHref} />
      </div>
    </div>
  );
}
