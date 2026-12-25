import { useSettings } from "@/lib/settings/context";
import { useDocumentHead } from "@/lib/useDocumentHead";

/**
 * The tab title of a shop window page: "<page> — <shop name>", or the shop name alone on the home page. Without it
 * the tab keeps index.html's "Satio" title, which is the platform's name and not the shop's (UI/UX audit, P0).
 * With no shop name yet (settings still loading, or a screen without them) the title is left as it is.
 */
export function usePageTitle(locale: string, page?: string | null, noindex?: boolean) {
  const { getStoreName } = useSettings();
  const store = typeof getStoreName === "function" ? getStoreName(locale).trim() : "";
  useDocumentHead({ title: store ? (page ? `${page} — ${store}` : store) : undefined, noindex });
}
