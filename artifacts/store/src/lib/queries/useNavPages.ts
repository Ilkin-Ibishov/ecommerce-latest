import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { resolveNavPages, type NavPage } from "@/lib/nav-pages";
import { getStoreId } from "@/lib/store-context";

export interface RawNavPage extends NavPage {
  show_in_header: boolean;
  show_in_footer: boolean;
}

export interface NavPagesResult {
  headerPages: RawNavPage[];
  footerPages: RawNavPage[];
}

const TTL_MS = 60_000;
const EMPTY: NavPagesResult = { headerPages: [], footerPages: [] };
const cache = new Map<string, { promise: Promise<NavPagesResult>; expiresAt: number }>();

export function clearNavPagesCache(): void {
  cache.clear();
}

async function loadNavPages(locale: string): Promise<NavPagesResult> {
  const res = await apiFetch(`/pages?locale=${encodeURIComponent(locale)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const pages = (await res.json()) as RawNavPage[];

  const rawHeader = pages
    .filter((p) => p.show_in_header)
    .sort((a, b) => a.sort_order - b.sort_order);
  const rawFooter = pages
    .filter((p) => p.show_in_footer)
    .sort((a, b) => a.sort_order - b.sort_order);

  const needsFallback = [...rawHeader, ...rawFooter].some((p) => !p.title?.trim());
  let fallbackPages: RawNavPage[] = [];
  if (needsFallback) {
    const fallbackLocale = locale === "az" ? "en" : "az";
    try {
      const fbRes = await apiFetch(`/pages?locale=${encodeURIComponent(fallbackLocale)}`);
      if (fbRes.ok) fallbackPages = (await fbRes.json()) as RawNavPage[];
    } catch {
      // Non-critical fallback lookup; keep resolved primary titles.
    }
  }

  return {
    headerPages: resolveNavPages(rawHeader, fallbackPages),
    footerPages: resolveNavPages(rawFooter, fallbackPages),
  };
}

/**
 * Fetches header & footer nav pages once per store+locale and shares the in-flight promise
 * (with a 60 s TTL) so Header and Footer never fire duplicate `/api/pages` requests.
 */
export function fetchNavPages(locale: string, now = Date.now()): Promise<NavPagesResult> {
  const key = `${getStoreId()}:${locale}`;
  const hit = cache.get(key);
  if (hit && now < hit.expiresAt) return hit.promise;

  const promise = loadNavPages(locale).catch(() => {
    cache.delete(key);
    return EMPTY;
  });
  cache.set(key, { promise, expiresAt: now + TTL_MS });
  return promise;
}

export function useNavPages(locale: string): NavPagesResult {
  const [result, setResult] = useState<NavPagesResult>(EMPTY);

  useEffect(() => {
    let cancelled = false;
    fetchNavPages(locale).then((data) => {
      if (!cancelled) setResult(data);
    });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  return result;
}
