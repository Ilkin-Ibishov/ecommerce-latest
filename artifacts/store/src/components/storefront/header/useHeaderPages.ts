import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { resolveNavPages } from "@/lib/nav-pages";

export interface NavPage {
  id: string;
  slug: string;
  title: string;
  show_in_header: boolean;
  show_in_footer: boolean;
  sort_order: number;
}

/** Published pages marked "show in header", in order, with a title from the other language when one is empty. */
export function useHeaderPages(locale: string): NavPage[] {
  const [pages, setPages] = useState<NavPage[]>([]);

  useEffect(() => {
    apiFetch(`/pages?locale=${locale}`)
      .then((r) => (r.ok ? r.json() : []))
      .then(async (data: NavPage[]) => {
        const headerPages = data
          .filter((p) => p.show_in_header)
          .sort((a, b) => a.sort_order - b.sort_order);
        const needsFallback = headerPages.some((p) => !p.title?.trim());
        let fallbackPages: NavPage[] = [];
        if (needsFallback) {
          const fallbackLocale = locale === "az" ? "en" : "az";
          try {
            const fbRes = await apiFetch(`/pages?locale=${fallbackLocale}`);
            if (fbRes.ok) fallbackPages = await fbRes.json();
          } catch {
            // ignore fallback fetch failure
          }
        }
        setPages(resolveNavPages(headerPages, fallbackPages));
      })
      .catch(() => setPages([]));
  }, [locale]);

  return pages;
}
