import { useEffect, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { apiFetch } from "@/lib/api-client";
import { ProductGrid } from "@/components/storefront/ProductGrid";
import { ProductSkeletonGrid } from "@/components/storefront/ProductSkeleton";
import { useI18n } from "@/lib/i18n/context";
import { useSettings } from "@/lib/settings/context";
import { useDocumentHead } from "@/lib/useDocumentHead";
import { getTranslatedField } from "@/lib/utils";
import { ArrowUpDown, ChevronDown } from "lucide-react";
import { StorefrontBreadcrumb, resolveBreadcrumbPath, type BreadcrumbSegment } from "@/components/storefront/StorefrontBreadcrumb";
import { getCategoriesTree } from "@/lib/queries/categories";
import { createClient } from "@/lib/supabase/client";
import { CategoryChips } from "@/components/storefront/category/CategoryChips";

const SORT_OPTIONS = [
  { value: "sort_order", labelKey: "CategoryPage.sortRecommended" },
  { value: "price_asc", labelKey: "CategoryPage.sortPriceAsc" },
  { value: "price_desc", labelKey: "CategoryPage.sortPriceDesc" },
  { value: "newest", labelKey: "CategoryPage.sortNewest" },
];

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
  const [sortOpen, setSortOpen] = useState(false);
  const [breadcrumbSegments, setBreadcrumbSegments] = useState<BreadcrumbSegment[]>([]);

  const categoryName = category
    ? getTranslatedField(category.category_translations, locale, "name", category.slug)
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
        setProducts(json.products ?? []);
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

  if (loading) return (
    <div className="container mx-auto px-4 py-8">
      <ProductSkeletonGrid count={8} />
    </div>
  );
  if (notFound) return (
    <div className="container mx-auto px-4 py-16 text-center">
      <h1 className="text-2xl font-bold mb-4">{t("CategoryPage.notFound")}</h1>
      <Link href={`/${locale}/categories`} className="text-brand hover:underline">{t("CategoryPage.backToCategories")}</Link>
    </div>
  );

  const getTitle = (translations: any[]) =>
    getTranslatedField(translations, locale, "title", t("CategoryPage.untitled"));

  const catTitle = category ? getTitle(category.category_translations) : "";
  const totalPages = Math.ceil(count / pageSize);
  const currentSort = SORT_OPTIONS.find(o => o.value === sortParam) ?? SORT_OPTIONS[0];

  const buildUrl = (overrides: Record<string, string | null>) => {
    const p = new URLSearchParams(search);
    Object.entries(overrides).forEach(([k, v]) => {
      if (v === null) p.delete(k); else p.set(k, v);
    });
    p.delete("page");
    const qs = p.toString();
    return `/${locale}/categories/${slug}${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="container mx-auto px-4 py-8">
      {/* Breadcrumb */}
      <div className="mb-6">
        <StorefrontBreadcrumb
          segments={breadcrumbSegments}
          currentLabel={catTitle}
        />
      </div>

      <div className="flex items-end justify-between mb-6 pb-4 border-b border-border gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight hero-rise">{catTitle}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{t("CategoryPage.productCount").replace("{count}", String(count))}</p>
        </div>
        {/* Sort */}
        <div className="relative">
          <button
            onClick={() => setSortOpen(!sortOpen)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm hover:bg-accent transition"
          >
            <ArrowUpDown size={14} />
            {t(currentSort.labelKey)}
            <ChevronDown size={13} className={`transition-transform ${sortOpen ? "rotate-180" : ""}`} />
          </button>
          {sortOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setSortOpen(false)} />
              <div className="absolute right-0 top-full mt-1 w-52 bg-background border border-border rounded-xl shadow-lg z-40 overflow-hidden">
                {SORT_OPTIONS.map((opt) => (
                  <Link key={opt.value} href={buildUrl({ sort: opt.value })}
                    onClick={() => setSortOpen(false)}
                    className={`block px-4 py-2.5 text-sm transition hover:bg-accent ${sortParam === opt.value ? "text-brand font-semibold bg-primary/5" : ""}`}>
                    {t(opt.labelKey)}
                  </Link>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <CategoryChips locale={locale} total={category?.product_count ?? count} subcategories={subcategories}
        activeSub={subParam} buildHref={(sub) => buildUrl({ sub })} />

      {products.length === 0 ? (
        <div className="text-center py-24 text-muted-foreground">
          <p className="text-xl">{t("CategoryPage.noProducts")}</p>
          <Link href={`/${locale}/products`} className="text-brand text-sm hover:underline mt-2 block">{t("CategoryPage.browseAll")}</Link>
        </div>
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
            brand: product.brand,
          }))}
          loading={false}
          locale={locale}
          headingLevel={2}
        />
      )}

      {totalPages > 1 && (
        <div className="flex justify-center gap-2 mt-10">
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
            <Link key={p} href={`/${locale}/categories/${slug}?page=${p}${sortParam !== "sort_order" ? `&sort=${sortParam}` : ""}${subParam ? `&sub=${encodeURIComponent(subParam)}` : ""}`}
              className={`w-9 h-9 flex items-center justify-center rounded-lg text-sm font-medium transition ${p === page ? "bg-primary text-primary-foreground" : "border border-border hover:bg-accent"}`}>
              {p}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
