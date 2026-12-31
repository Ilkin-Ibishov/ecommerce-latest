import { useCallback, useEffect, useRef } from "react";
import { useLocation, useSearch } from "wouter";

interface Options<Tab extends string> {
  /** The list's path, e.g. "/admin/returns". */
  basePath: string;
  /** The tab shown now, as the page reads it from the URL. */
  tab: Tab;
  /** The tab that shows every status; a search reads as this tab. */
  allTab: Tab;
  /** The tab with no `status` in the URL. */
  defaultTab: Tab;
  /** The committed (trimmed) search. */
  search: string;
}

/**
 * Status tabs whose search spans every status (#354, #909). Starting a search on a filtered tab drops `status`, so
 * the list reads as All; clearing the search puts back the tab it left. A tab the user picks during the search stays:
 * call `forgetTab()` when they pick one.
 */
export function useSearchTabSwitch<Tab extends string>({ basePath, tab, allTab, defaultTab, search }: Options<Tab>) {
  const rawSearch = useSearch();
  const [, navigate] = useLocation();
  const prevSearchRef = useRef(search);
  const tabBeforeSearchRef = useRef<Tab | null>(null);

  useEffect(() => {
    const wasEmpty = prevSearchRef.current === "";
    prevSearchRef.current = search;
    const params = new URLSearchParams(rawSearch);
    if (wasEmpty && search !== "" && tab !== allTab) {
      tabBeforeSearchRef.current = tab;
      params.delete("page");
      params.delete("status");
    } else if (!wasEmpty && search === "") {
      const back = tabBeforeSearchRef.current;
      tabBeforeSearchRef.current = null;
      // A tab picked during the search is still in the URL, and the default tab needs no status.
      if (!back || back === defaultTab || params.has("status")) return;
      params.delete("page");
      params.delete("q");
      params.set("status", back);
    } else {
      return;
    }
    const qs = params.toString();
    navigate(`${basePath}${qs ? `?${qs}` : ""}`, { replace: true });
  }, [search, tab, allTab, defaultTab, basePath, rawSearch, navigate]);

  const forgetTab = useCallback(() => {
    tabBeforeSearchRef.current = null;
  }, []);
  return { forgetTab };
}
