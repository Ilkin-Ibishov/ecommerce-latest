import { useEffect, useState, useCallback } from "react";
import { apiFetch } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/context";
import { useSettings } from "@/lib/settings/context";
import { useDocumentHead } from "@/lib/useDocumentHead";
import { FileQuestion, RefreshCw, WifiOff } from "lucide-react";
import { Link } from "wouter";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoLayout } from "@/components/storefront/info/InfoLayout";
import { cmsContentClass } from "@/components/storefront/info/cmsContentClass";
import { getCanonicalOrigin } from "@/lib/store-context";
import { sanitizeCmsHtml } from "@/lib/sanitize-cms-html";

import { dButtonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
interface PageTranslation {
  id: string;
  locale: string;
  title: string;
  content: string;
  meta_title: string | null;
  meta_description: string | null;
}

interface CmsPageData {
  id: string;
  slug: string;
  translation: PageTranslation;
  available_locales: string[];
}

type PageState = "loading" | "success" | "not-found" | "error";

export default function CmsPage({ locale, slug }: { locale: string; slug: string }) {
  const { t } = useI18n();
  const { getStoreName } = useSettings();
  const storeName = getStoreName(locale);
  const [state, setState] = useState<PageState>("loading");
  const [page, setPage] = useState<CmsPageData | null>(null);
  const showSkeleton = useDelayedFlag(state === "loading");

  const metaTitle = page?.translation?.meta_title?.trim();
  const metaDescription = page?.translation?.meta_description?.trim();

  useDocumentHead({
    title: page?.translation ? `${metaTitle || page.translation.title} — ${storeName}` : storeName,
    description: metaDescription || undefined,
    noindex: state === "not-found",
  });

  const fetchPage = useCallback(async () => {
    setState("loading");
    setPage(null);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const res = await apiFetch(`/pages/${slug}?locale=${locale}`, { signal: controller.signal });

      clearTimeout(timeout);

      if (res.status === 404) {
        setState("not-found");
        return;
      }

      if (!res.ok) {
        setState("error");
        return;
      }

      const data: CmsPageData = await res.json();
      setPage(data);
      setState("success");
    } catch (err: any) {
      clearTimeout(timeout);
      if (err.name === "AbortError") {
        setState("error");
      } else {
        setState("error");
      }
    }
  }, [slug, locale]);

  useEffect(() => {
    fetchPage();
  }, [fetchPage]);

  // Hreflang alternate links — one per available locale (title/description/canonical live in useDocumentHead)
  useEffect(() => {
    if (state !== "success" || !page) return;

    const { available_locales, slug: pageSlug } = page;
    const origin = getCanonicalOrigin() ?? window.location.origin;
    const hreflangTags: HTMLLinkElement[] = [];
    for (const loc of available_locales) {
      const tag = document.createElement("link");
      tag.setAttribute("rel", "alternate");
      tag.setAttribute("hreflang", loc);
      tag.setAttribute("href", `${origin}/${loc}/page/${pageSlug}`);
      tag.setAttribute("data-cms-seo", "true");
      document.head.appendChild(tag);
      hreflangTags.push(tag);
    }

    return () => {
      hreflangTags.forEach((tag) => tag.remove());
    };
  }, [state, page]);

  if (state === "loading") {
    return (
      <div className="mx-auto w-full max-w-[1080px] px-4 pb-16 pt-6 sm:px-6 sm:pt-10 lg:pt-14" role="status" aria-label={t("Common.loading")}>
        {showSkeleton && (
          <div className="max-w-[680px] space-y-4" aria-hidden="true">
            <Skeleton className="h-10 w-3/4 rounded-[10px]" />
            <Skeleton className="mt-8 h-4 w-full rounded-md" />
            <Skeleton className="h-4 w-11/12 rounded-md" />
            <Skeleton className="h-4 w-4/5 rounded-md" />
            <Skeleton className="mt-6 h-4 w-full rounded-md" />
            <Skeleton className="h-4 w-2/3 rounded-md" />
          </div>
        )}
      </div>
    );
  }

  if (state === "not-found") {
    return (
      <EmptyState icon={FileQuestion} as="h1" title={t("CmsPage.notFound")} message={t("CmsPage.notFoundDescription")}>
        <Link href={`/${locale}`} className={dButtonVariants({ size: "touch", className: "w-full px-6 sm:w-auto" })}>{t("StoreBuy.states.goHome")}</Link>
      </EmptyState>
    );
  }

  if (state === "error") {
    return (
      <EmptyState icon={WifiOff} as="h1" title={t("Common.error")} message={t("CmsPage.loadError")} role="alert">
        <button type="button" onClick={fetchPage} className={dButtonVariants({ size: "touch", className: "w-full px-6 sm:w-auto" })}>
          <RefreshCw className="size-4" aria-hidden="true" />
          {t("Common.retry")}
        </button>
      </EmptyState>
    );
  }

  // Success state: HTML cleaned by the API on save (sanitize-html) and again here (DOMPurify, TR-1).
  return (
    <InfoLayout locale={locale} title={page!.translation.title}>
      <div className={cmsContentClass} dangerouslySetInnerHTML={{ __html: sanitizeCmsHtml(page!.translation.content) }} />
    </InfoLayout>
  );
}
