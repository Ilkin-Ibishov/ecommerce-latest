import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";

/**
 * Options for {@link useAdminList}.
 *
 * @see Architecture-refactoring design §6 (Frontend admin-list hook + table components, R6).
 */
export interface UseAdminListOptions<Row> {
  /**
   * Data fetcher. Receives the resolved pagination window, the committed
   * (debounced) search term, and an AbortSignal that is triggered when the
   * request is superseded so out-of-order results can be discarded.
   */
  fetcher: (args: {
    offset: number;
    limit: number;
    search: string;
    signal: AbortSignal;
  }) => Promise<{ rows: Row[]; count: number }>;
  /** Page size. Defaults to 30 (matches the existing admin pages). */
  pageSize?: number;
  /** Base path used for URL-state sync, e.g. "/admin/orders". */
  basePath: string;
  /**
   * Debounce delay (ms) applied to searchInput → search. Defaults to 350,
   * matching the existing admin pages (behavior preservation, R6.1).
   */
  debounceMs?: number;
  /**
   * Optional reactive filter/query dependencies. When provided and any element
   * changes (compared with Object.is), the hook resets to page 1 and refetches.
   * `fetcher` identity changes alone never trigger a refetch (use `deps` or
   * `refetch()`), so inline arrow fetchers are safe without memoization.
   */
  deps?: ReadonlyArray<unknown>;
}

/**
 * Result of {@link useAdminList}.
 */
export interface UseAdminListResult<Row> {
  rows: Row[];
  count: number;
  loading: boolean;
  error: Error | null;
  page: number;
  pageSize: number;
  /** Committed (debounced) search value. */
  search: string;
  /** Immediate input value (feeds the SearchInput). */
  searchInput: string;
  setSearchInput: (v: string) => void;
  setPage: (p: number) => void;
  totalPages: number;
  /** Manually trigger a fresh fetch using the latest fetcher and current window. */
  refetch: () => void;
}

const DEFAULT_PAGE_SIZE = 30;
const DEFAULT_DEBOUNCE_MS = 350;

function areDepsEqual(
  a: ReadonlyArray<unknown> | undefined,
  b: ReadonlyArray<unknown> | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

/**
 * Parse the admin-list URL state from a query string (the value returned by
 * wouter's `useSearch`, without the leading "?").
 *
 * Mirrors the inline parsing used by the existing admin pages: `page` defaults
 * to 1 and is clamped to a minimum of 1; `q` defaults to "".
 */
export function parseAdminListParams(search: string): { page: number; q: string } {
  const params = new URLSearchParams(search);
  const parsed = parseInt(params.get("page") ?? "1", 10);
  const page = Number.isNaN(parsed) ? 1 : Math.max(1, parsed);
  const q = params.get("q") ?? "";
  return { page, q };
}

/**
 * Build an admin-list href, preserving any other query params already present
 * in `currentSearch` (e.g. an OrdersPage `status` filter). Reproduces the
 * existing `buildHref` URL-state behavior:
 * - `page` is omitted when it is 1 (only set when > 1)
 * - `q` is omitted when empty
 */
export function buildAdminListHref(
  basePath: string,
  currentSearch: string,
  next: { page?: number; q?: string },
): string {
  const params = new URLSearchParams(currentSearch);

  if (next.q !== undefined) {
    if (next.q) params.set("q", next.q);
    else params.delete("q");
  }

  if (next.page !== undefined) {
    const normalizedPage = Number.isFinite(next.page) ? Math.floor(next.page) : 1;
    if (normalizedPage > 1) params.set("page", String(normalizedPage));
    else params.delete("page");
  }

  const qs = params.toString();
  return `${basePath}${qs ? `?${qs}` : ""}`;
}

/**
 * URL-driven admin list controller: reads `page`/`q` from the URL, debounces
 * the search input, resets to page 1 on a new search, syncs page/search to the
 * query params (preserving other params), and runs abortable fetches so
 * out-of-order responses are discarded. On fetch failure it clears `loading`,
 * preserves the prior `rows`, and sets `error` (R6.7).
 */
export function useAdminList<Row>(opts: UseAdminListOptions<Row>): UseAdminListResult<Row> {
  const { basePath } = opts;
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;
  const debounceMs = opts.debounceMs ?? DEFAULT_DEBOUNCE_MS;

  const rawSearch = useSearch();
  const [, navigate] = useLocation();

  const { page, q: urlQ } = parseAdminListParams(rawSearch);
  const offset = (page - 1) * pageSize;

  // Immediate input value and the committed (debounced) search value.
  const [searchInput, setSearchInput] = useState(urlQ);
  const [search, setSearch] = useState(urlQ);

  const [rows, setRows] = useState<Row[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  // Latest-value refs so effects/callbacks can read current values without
  // adding churny dependencies.
  const fetcherRef = useRef(opts.fetcher);
  fetcherRef.current = opts.fetcher;
  const rawSearchRef = useRef(rawSearch);
  rawSearchRef.current = rawSearch;
  const searchRef = useRef(search);
  searchRef.current = search;
  const pageRef = useRef(page);
  pageRef.current = page;
  const basePathRef = useRef(basePath);
  basePathRef.current = basePath;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const lastCommittedQRef = useRef(urlQ);

  // Track shallow changes to optional `deps` without requiring callers to wrap
  // `fetcher` in useCallback.
  const prevDepsRef = useRef<ReadonlyArray<unknown> | undefined>(opts.deps);
  const depsVersionRef = useRef(0);
  if (opts.deps !== undefined && !areDepsEqual(prevDepsRef.current, opts.deps)) {
    prevDepsRef.current = opts.deps;
    depsVersionRef.current += 1;
  }
  const depsVersion = depsVersionRef.current;
  const lastFetchedDepsVersionRef = useRef(depsVersion);

  // Sync external URL `q` changes back into input/search state without
  // clobbering keystrokes typed right after a local debounce commit.
  useEffect(() => {
    if (urlQ !== lastCommittedQRef.current) {
      lastCommittedQRef.current = urlQ;
      setSearchInput(urlQ);
      setSearch(urlQ);
    }
  }, [urlQ]);

  // Reset to page 1 when explicit `deps` change while on a later page.
  useEffect(() => {
    if (depsVersion > 0 && pageRef.current > 1) {
      navigateRef.current(buildAdminListHref(basePathRef.current, rawSearchRef.current, { page: 1 }), {
        replace: true,
      });
    }
  }, [depsVersion]);

  // Debounce searchInput → committed search. On a real change, commit the value
  // and reset to page 1 while preserving other query params (R6.1).
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput !== searchRef.current) {
        lastCommittedQRef.current = searchInput;
        setSearch(searchInput);
        navigateRef.current(buildAdminListHref(basePathRef.current, rawSearchRef.current, { q: searchInput, page: 1 }), {
          replace: true,
        });
      }
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [searchInput, debounceMs]);

  // Abortable fetch keyed only on the resolved window, committed search, explicit
  // deps version, and manual refetch(). `fetcher` identity is never a dependency,
  // preventing infinite fetch/abort loops when callers pass inline arrow functions.
  useEffect(() => {
    // If explicit deps changed while on page > 1, wait for the reset-to-page-1
    // navigation effect so we don't fire a wasted request for the stale page.
    if (depsVersion !== lastFetchedDepsVersionRef.current && pageRef.current > 1) {
      return;
    }
    lastFetchedDepsVersionRef.current = depsVersion;

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetcherRef
      .current({ offset, limit: pageSize, search, signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        const maxPage = Math.max(1, Math.ceil(result.count / pageSize));
        if (pageRef.current > maxPage) {
          navigateRef.current(buildAdminListHref(basePathRef.current, rawSearchRef.current, { page: maxPage }), {
            replace: true,
          });
          return;
        }
        setRows(result.rows);
        setCount(result.count);
        setLoading(false);
      })
      .catch((err: unknown) => {
        // Ignore superseded (aborted) requests — they must not surface as errors.
        if (controller.signal.aborted) return;
        // Preserve prior rows; clear loading; set error (R6.7).
        setError(err instanceof Error ? err : new Error(String(err)));
        setLoading(false);
      });

    return () => controller.abort();
  }, [offset, pageSize, search, depsVersion, refreshNonce]);

  const setPage = useCallback(
    (p: number) => {
      navigate(buildAdminListHref(basePath, rawSearchRef.current, { page: p }));
    },
    [basePath, navigate],
  );

  const refetch = useCallback(() => {
    setRefreshNonce((n) => n + 1);
  }, []);

  const totalPages = Math.ceil(count / pageSize);

  return {
    rows,
    count,
    loading,
    error,
    page,
    pageSize,
    search,
    searchInput,
    setSearchInput,
    setPage,
    totalPages,
    refetch,
  };
}
