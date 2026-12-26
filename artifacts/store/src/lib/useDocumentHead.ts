import { useEffect } from "react";
import { getCanonicalOrigin } from "@/lib/store-context";

interface DocumentHeadOptions {
  title?: string;
  description?: string;
  canonical?: string;
  noindex?: boolean;
}

function upsertMeta(name: string, content: string | undefined) {
  if (typeof document === "undefined") return;
  let el = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!content) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute("name", name);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonical(href: string | undefined) {
  if (typeof document === "undefined") return;
  let el = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!href) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

/**
 * Updates document.title, meta description, canonical link, and optional noindex robots tag.
 */
export function useDocumentHead({
  title,
  description,
  canonical,
  noindex,
}: DocumentHeadOptions) {
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (title) {
      document.title = title;
    }
    const trimmedDescription = description?.trim();
    if (trimmedDescription) {
      upsertMeta("description", trimmedDescription);
    }
    upsertMeta("robots", noindex ? "noindex, nofollow" : undefined);
    const canonicalUrl =
      canonical ??
      (typeof window !== "undefined"
        ? `${getCanonicalOrigin() ?? window.location.origin}${window.location.pathname}`
        : undefined);
    upsertCanonical(canonicalUrl);
  }, [title, description, canonical, noindex]);
}
