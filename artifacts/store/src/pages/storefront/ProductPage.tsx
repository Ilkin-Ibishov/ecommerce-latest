import { apiFetch } from "@/lib/api-client";
import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { selectProductBySlug, selectApprovedComments, selectProductAvailability, withFromPrice } from "@/lib/queries/storefront-reads";
import ProductDetail from "@/components/storefront/ProductDetail";
import { trackView } from "@/components/storefront/RecentlyViewed";
import { captureEvent } from "@/lib/posthog";
import { useI18n } from "@/lib/i18n/context";
import { useSettings } from "@/lib/settings/context";
import { useDocumentHead } from "@/lib/useDocumentHead";
import { getTranslatedField } from "@/lib/utils";
import { StorefrontBreadcrumb, resolveBreadcrumbPath, type BreadcrumbSegment } from "@/components/storefront/StorefrontBreadcrumb";
import { getCategoriesTree } from "@/lib/queries/categories";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { EmptyState } from "@/components/ui/empty-state";

import { D_CONTAINER } from "@/lib/design/d-classes";
import { dButtonVariants } from "@/components/ui/button";
// Kept for a minute, so going back to a product shows it at once instead of reading everything again.
const CACHE = { staleTime: 60_000, retry: false } as const;

export default function ProductPage({ locale, slug }: { locale: string; slug: string }) {
  const { t } = useI18n();
  const { getStoreName } = useSettings();
  const storeName = getStoreName(locale);

  const productQuery = useQuery({
    ...CACHE,
    queryKey: ["storefront", "product", slug],
    queryFn: async () => {
      const { data, error } = await selectProductBySlug(createClient(), slug);
      if (error) throw error;
      return data ?? null;
    },
  });
  const data = productQuery.data ?? null;
  const id: string | undefined = data?.id;
  const categoryId: string | undefined = (data?.product_categories as any[] | undefined)?.[0]?.category_id;

  // Each read lands on its own: stock and add-to-cart never wait for specs or related products.
  const availability = useQuery({
    ...CACHE,
    queryKey: ["storefront", "availability", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await selectProductAvailability(createClient(), id!);
      if (res.error) throw res.error;
      return res.data ?? [];
    },
  });
  const comments = useQuery({
    ...CACHE,
    queryKey: ["storefront", "comments", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await selectApprovedComments(createClient(), id!);
      if (res?.error) throw res.error;
      return res?.data ?? [];
    },
  });
  const specs = useQuery({
    ...CACHE,
    queryKey: ["storefront", "specs", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await apiFetch(`/products/${id}/specs`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
  });
  const related = useQuery({
    ...CACHE,
    queryKey: ["storefront", "related", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await apiFetch(`/products/${id}/related`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = await res.json();
      return withFromPrice(createClient(), Array.isArray(list) ? list : []);
    },
  });
  const categories = useQuery({
    ...CACHE,
    queryKey: ["storefront", "categories-tree"],
    enabled: Boolean(categoryId),
    queryFn: () => getCategoriesTree(createClient()),
  });

  const breadcrumbSegments = useMemo<BreadcrumbSegment[]>(
    () =>
      categoryId && categories.data
        ? resolveBreadcrumbPath(categories.data, categoryId, locale).map((seg) => ({ ...seg, href: `/${locale}${seg.href}` }))
        : [],
    [categories.data, categoryId, locale],
  );

  const product = useMemo(() => {
    if (!data) return null;
    const translations = data.product_translations as any[];
    const picked = translations.find((t: any) => t.lang_code === locale) ?? translations[0];
    const base = {
      ...data,
      _sortedImages: [...(data.product_images ?? [])].sort((a: any, b: any) => a.sort_order - b.sort_order),
      _translation: {
        title: getTranslatedField(translations, locale, "title", "Product"),
        description: picked?.description ?? null,
      },
      _comments: Array.isArray(comments.data) ? comments.data : [],
      _specs: Array.isArray(specs.data) ? specs.data : [],
      _related: Array.isArray(related.data) ? related.data : [],
    };
    // A failed availability read keeps the product row's stock, as before.
    if (availability.isPending) return base;
    const rows: any[] = availability.data ?? [];
    const unlimited = rows.some((r) => r.available_quantity === null);
    const stock = unlimited
      ? null
      : rows.length > 0 ? rows.reduce((acc, r) => acc + Number(r.available_quantity), 0) : data.stock;
    return { ...base, stock, available_quantity: stock, availableStock: stock, _availabilityRows: rows };
  }, [data, locale, comments.data, specs.data, related.data, availability.data, availability.isPending]);

  const loading = productQuery.isPending;
  const notFound = !loading && !product;
  const availabilityPending = Boolean(data) && availability.isPending;
  const showSkeleton = useDelayedFlag(loading);

  useDocumentHead({
    title: product?._translation?.title ? `${product._translation.title} — ${storeName}` : storeName,
    description: product?._translation?.description ?? undefined,
    noindex: notFound,
  });

  const price = data?.price;
  useEffect(() => {
    if (!id) return;
    trackView(id);
    captureEvent("product_viewed", { product_id: id, slug, price });
  }, [id, slug, price]);

  if (loading) return (
    <div className={cn(D_CONTAINER, "pt-4 pb-16")} aria-busy="true">
      {showSkeleton && (
        <div aria-hidden className="d-fade">
          <Skeleton className="mb-6 h-4 w-48 rounded" />
          <div className="grid gap-6 md:gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14">
            <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[76px_minmax(0,1fr)] lg:gap-3.5">
              <div className="hidden flex-col gap-2.5 lg:flex">
                {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="size-[76px] rounded-[10px]" />)}
              </div>
              <Skeleton className="-mx-4 aspect-square md:mx-0 md:rounded-xl" />
            </div>
            <div className="flex flex-col gap-4">
              <Skeleton className="h-4 w-24 rounded" />
              <Skeleton className="h-9 w-4/5 rounded" />
              <Skeleton className="h-9 w-40 rounded" />
              <Skeleton className="h-4 w-32 rounded" />
              <div className="flex gap-2.5 pt-2">
                <Skeleton className="h-14 w-[132px] rounded-[10px]" />
                <Skeleton className="h-14 flex-1 rounded-[10px]" />
                <Skeleton className="size-14 rounded-[10px]" />
              </div>
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
  if (!product) return (
    <div className={cn(D_CONTAINER, "py-12 md:py-20")}>
      <EmptyState variant="muted" title={t("ProductPage.notFound")} as="h1">
        <Link href={`/${locale}/products`} className={dButtonVariants({ variant: "outline", size: "touch" })}>{t("ProductPage.notFoundBack")}</Link>
      </EmptyState>
    </div>
  );

  return (
    <div className={cn(D_CONTAINER, "pt-1 md:pt-4")}>
      <StorefrontBreadcrumb
        segments={breadcrumbSegments}
        currentLabel={product._translation.title}
        compact
      />
      <ProductDetail
        key={product.id}
        product={product}
        images={product._sortedImages}
        translation={product._translation}
        comments={product._comments}
        specs={product._specs}
        related={product._related}
        availabilityPending={availabilityPending}
        locale={locale}
      />
    </div>
  );
}
