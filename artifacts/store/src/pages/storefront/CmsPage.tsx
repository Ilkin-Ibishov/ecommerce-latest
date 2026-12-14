import { useEffect, useState, useCallback } from "react";
import { apiFetch } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/context";
import { useSettings } from "@/lib/settings/context";
import { useDocumentHead } from "@/lib/useDocumentHead";
import { FileQuestion, RefreshCw, WifiOff } from "lucide-react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { EmptyState } from "@/components/ui/empty-state";
import { cmsContentClass } from "@/components/storefront/info/cmsContentClass";
import { getCanonicalOrigin } from "@/lib/store-context";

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

  useDocumentHead({
    title: page?.translation ? `${page.translation.meta_title || page.translation.title} — ${storeName}` : storeName,
    description: page?.translation?.meta_description ?? undefined,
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

  // SEO: set document title, meta description, canonical, and hreflang tags
  useEffect(() => {
    if (state !== "success" || !page) return;

    const { translation, available_locales, slug: pageSlug } = page;

    // Set document title: meta_title if non-empty, else fall back to title
    const metaTitle = translation.meta_title?.trim();
    const previousTitle = document.title;
    document.title = metaTitle ? metaTitle : translation.title;

    // Meta description: create/update if non-empty, remove otherwise
    const metaDesc = translation.meta_description?.trim();
    let descTag = document.querySelector('meta[name="description"]') as HTMLMetaElement | null;
    if (metaDesc) {
      if (!descTag) {
        descTag = document.createElement("meta");
        descTag.setAttribute("name", "description");
        document.head.appendChild(descTag);
      }
      descTag.setAttribute("content", metaDesc);
      descTag.setAttribute("data-cms-seo", "true");
    } else if (descTag && descTag.getAttribute("data-cms-seo") === "true") {
      descTag.remove();
    }

    // Canonical link
    const origin = getCanonicalOrigin() ?? window.location.origin;
    let canonicalTag = document.querySelector('link[rel="canonical"][data-cms-seo="true"]') as HTMLLinkElement | null;
    if (!canonicalTag) {
      canonicalTag = document.createElement("link");
      canonicalTag.setAttribute("rel", "canonical");
      canonicalTag.setAttribute("data-cms-seo", "true");
      document.head.appendChild(canonicalTag);
    }
    canonicalTag.setAttribute("href", `${origin}/${locale}/page/${pageSlug}`);

    // Hreflang alternate links — one per available locale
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

    // Cleanup on unmount or when slug/locale changes
    return () => {
      document.title = previousTitle;

      const injectedDesc = document.querySelector('meta[name="description"][data-cms-seo="true"]');
      if (injectedDesc) injectedDesc.remove();

      const injectedCanonical = document.querySelector('link[rel="canonical"][data-cms-seo="true"]');
      if (injectedCanonical) injectedCanonical.remove();

      hreflangTags.forEach((tag) => tag.remove());
    };
  }, [state, page, locale, slug]);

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

  // Success state — render HTML content (sanitized server-side with sanitize-html on save)
  return (
    <div className="mx-auto w-full max-w-[1080px] px-4 pb-16 pt-6 sm:px-6 sm:pt-10 lg:pt-14">
      <article className="d-rise">
        <h1 className="max-w-[680px] text-[28px] font-bold leading-tight tracking-tight text-ink sm:text-[36px]">{page!.translation.title}</h1>
        <div className={cn("mt-8", cmsContentClass)} dangerouslySetInnerHTML={{ __html: page!.translation.content }} />
      </article>
    </div>
  );
}
