import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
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
export default function ProductPage({ locale, slug }: { locale: string; slug: string }) {
  const [product, setProduct] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [availabilityPending, setAvailabilityPending] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [breadcrumbSegments, setBreadcrumbSegments] = useState<BreadcrumbSegment[]>([]);
  const { t } = useI18n();
  const showSkeleton = useDelayedFlag(loading);
  const { getStoreName } = useSettings();
  const storeName = getStoreName(locale);
  useDocumentHead({
    title: product?._translation?.title ? `${product._translation.title} — ${storeName}` : storeName,
    description: product?._translation?.description ?? undefined,
    noindex: notFound,
  });

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    // Reset state when slug changes to show loading and prevent stale data
    setLoading(true);
    setAvailabilityPending(false);
    setProduct(null);
    setNotFound(false);
    setBreadcrumbSegments([]);

    async function load() {
      let data: Awaited<ReturnType<typeof selectProductBySlug>>["data"] = null;
      try {
        const res = await selectProductBySlug(supabase, slug);
        data = res.data;
      } catch {
        if (!cancelled) {
          setNotFound(true);
          setLoading(false);
        }
        return;
      }
      if (cancelled) return;
      if (!data) { setNotFound(true); setLoading(false); return; }

      const sortedImages = [...(data.product_images ?? [])].sort((a: any, b: any) => a.sort_order - b.sort_order);
      const picked = (data.product_translations as any[]).find((t: any) => t.lang_code === locale)
        ?? (data.product_translations as any[])[0];
      const translation = {
        title: getTranslatedField(data.product_translations as any[], locale, "title", "Product"),
        description: picked?.description ?? null,
      };

      // Unblock above-the-fold render immediately after primary product lookup resolves.
      setAvailabilityPending(true);
      setProduct({
        ...data,
        _sortedImages: sortedImages,
        _translation: translation,
        _comments: [],
        _specs: [],
        _related: [],
      });
      setLoading(false);

      trackView(data.id);
      captureEvent("product_viewed", { product_id: data.id, slug, price: data.price });

      const categoryId = (data.product_categories as any[])?.[0]?.category_id;
      void Promise.resolve(selectApprovedComments(supabase, data.id))
        .then((res) => {
          if (!cancelled && Array.isArray(res?.data)) {
            const approvedComments = res.data;
            setProduct((prev: any) =>
              prev && prev.id === data.id ? { ...prev, _comments: approvedComments } : prev,
            );
          }
        })
        .catch(() => undefined);

      const secondaryPromise = Promise.all([
        apiFetch(`/products/${data.id}/specs`).then((r) => r.ok ? r.json() : []).catch(() => []),
        apiFetch(`/products/${data.id}/related`).then((r) => r.ok ? r.json() : [])
          .then((list) => withFromPrice(supabase, Array.isArray(list) ? list : [])).catch(() => []),
        Promise.resolve(selectProductAvailability(supabase, data.id)).catch(() => ({ data: [] })),
      ]);

      const breadcrumbPromise = categoryId
        ? getCategoriesTree(supabase)
            .then((tree) =>
              resolveBreadcrumbPath(tree, categoryId, locale).map((seg) => ({
                ...seg,
                href: `/${locale}${seg.href}`,
              })),
            )
            .catch(() => null)
        : Promise.resolve(null);

      const [specsRes, relatedRes, availRes] = await secondaryPromise;
      if (!cancelled) {
        const hasUnlimited = (availRes.data ?? []).some((r: any) => r.available_quantity === null);
        const totalAvail = hasUnlimited
          ? null
          : (availRes.data ?? []).reduce((acc: number, r: any) => acc + Number(r.available_quantity), 0);
        const effectiveStock = hasUnlimited
          ? null
          : (availRes.data && availRes.data.length > 0 ? totalAvail : data.stock);

        setProduct((prev: any) =>
          prev && prev.id === data.id
            ? {
                ...prev,
                stock: effectiveStock,
                available_quantity: effectiveStock,
                availableStock: effectiveStock,
                _availabilityRows: Array.isArray(availRes.data) ? availRes.data : [],
                _specs: Array.isArray(specsRes) ? specsRes : [],
                _related: Array.isArray(relatedRes) ? relatedRes : [],
              }
            : prev,
        );
        setAvailabilityPending(false);
      }

      const localizedPath = await breadcrumbPromise;
      if (!cancelled && localizedPath) {
        setBreadcrumbSegments(localizedPath);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [slug, locale]);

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
  if (notFound) return (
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
