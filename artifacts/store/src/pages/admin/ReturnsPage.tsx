import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useCallback, useEffect, useRef } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { resultCountText } from "@/lib/i18n/plural";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { formatDateTime } from "@/lib/format-date";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { Plus } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { Badge } from "@/components/ui/badge";
import type { Tone } from "@/lib/design/tones";
import { STATUS_LABEL, type ReturnRow, type ReturnStatus } from "@/lib/returns";

import { dButtonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { orderNo } from "@workspace/common";
type Filter = "all" | ReturnStatus;
// #909: the search line in the locale's plural form ("1 result", "3 результата").
const RETURNS_RESULT_KEYS = {
  one: "Admin.Returns.resultCountOne",
  few: "Admin.Returns.resultCountFew",
  many: "Admin.Returns.resultCount",
};

const PAGE_SIZE = 25;
const VALID_FILTERS = new Set<Filter>(["needs_owner", "posted", "rejected", "all"]);
const RETURN_TONE: Record<ReturnStatus, Tone> = { needs_owner: "warning", posted: "success", rejected: "neutral" };

function parseStatusParam(rawSearch: string): Filter {
  const params = new URLSearchParams(rawSearch);
  const raw = params.get("status");
  if (raw && VALID_FILTERS.has(raw as Filter)) return raw as Filter;
  return (params.get("q") ?? "").trim() ? "all" : "needs_owner";
}

// S11 returns list (AC 9, 13): the owner sees every return and the ones waiting for a decision first; a seller sees
// the returns they recorded. A return opens on its own page; a new one starts from a receipt or an order.
export default function ReturnsPage() {
  const { t, locale } = useI18n();
  // #541: a new return (POST /admin/returns) needs orders.manage|counter.manage.
  const canCreate = useAdminRole().allows("orders.manage|counter.manage");
  const rawSearch = useSearch();
  const [, navigate] = useLocation();
  const filter = parseStatusParam(rawSearch);

  // The tab a search moved away from, so clearing the search goes back to it (#909). A tab picked by hand drops it.
  const tabBeforeSearchRef = useRef<Filter | null>(null);

  const setFilter = useCallback(
    (next: Filter) => {
      tabBeforeSearchRef.current = null;
      const params = new URLSearchParams(rawSearch);
      params.delete("page");
      const hasQuery = (params.get("q") ?? "").trim() !== "";
      if (next === "needs_owner" && !hasQuery) params.delete("status");
      else params.set("status", next);
      const qs = params.toString();
      navigate(`/admin/returns${qs ? `?${qs}` : ""}`, { replace: true });
    },
    [navigate, rawSearch],
  );

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const ps = new URLSearchParams({
        limit: String(args.limit),
        offset: String(args.offset),
      });
      if (filter !== "all") ps.set("status", filter);
      if (args.search.trim()) ps.set("q", args.search.trim());
      const data = await adminJson<ReturnRow[] | { items?: ReturnRow[]; total?: number }>(
        `${apiUrl("/admin/returns")}?${ps.toString()}`,
        { signal: args.signal },
      );
      if (Array.isArray(data)) {
        return { rows: data, count: data.length };
      }
      return {
        rows: Array.isArray(data?.items) ? data.items : [],
        count: typeof data?.total === "number" ? data.total : 0,
      };
    },
    [filter],
  );

  const {
    rows,
    count,
    loading,
    error,
    page,
    totalPages,
    search,
    searchInput,
    setSearchInput,
  } = useAdminList<ReturnRow>({
    fetcher,
    basePath: "/admin/returns",
    pageSize: PAGE_SIZE,
    deps: [filter],
  });
  const trimmedSearch = search.trim();
  const prevSearchRef = useRef(trimmedSearch);

  // Starting a search switches from a filtered tab to All so receipts/orders in other statuses are not hidden;
  // clearing it goes back to that tab (#909).
  useEffect(() => {
    const wasEmpty = prevSearchRef.current === "";
    prevSearchRef.current = trimmedSearch;
    const params = new URLSearchParams(rawSearch);
    if (wasEmpty && trimmedSearch !== "" && filter !== "all") {
      tabBeforeSearchRef.current = filter;
      params.delete("page");
      params.delete("status");
    } else if (!wasEmpty && trimmedSearch === "") {
      const back = tabBeforeSearchRef.current;
      tabBeforeSearchRef.current = null;
      // Gözləyən is the tab with no status; a tab picked during the search stays in the URL as it is.
      if (!back || back === "needs_owner" || params.has("status")) return;
      params.delete("page");
      params.delete("q");
      params.set("status", back);
    } else {
      return;
    }
    const qs = params.toString();
    navigate(`/admin/returns${qs ? `?${qs}` : ""}`, { replace: true });
  }, [trimmedSearch, filter, rawSearch, navigate]);

  return (
    <div className="max-w-4xl space-y-5 md:space-y-6">
      <AdminPageHeader
        title={t("Admin.Returns.title")}
        subtitle={t("Admin.SellUi.returnsSubtitle")}
        actions={canCreate && (
          <Link href="/admin/returns/new" className={dButtonVariants()}>
            <Plus className="size-4" aria-hidden="true" />
            {t("Admin.Returns.new")}
          </Link>
        )}
      />
      <UnderlineTabs
        ariaLabel={t("Admin.Returns.filter")}
        active={filter}
        items={([
          ["needs_owner", "Admin.Returns.statusWaiting"],
          ["posted", "Admin.Returns.statusPosted"],
          ["rejected", "Admin.Returns.statusRejected"],
          ["all", "Admin.Returns.filterAll"],
        ] as const).map(([key, label]) => ({ key, label: t(label), onSelect: () => setFilter(key) }))}
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          debounceMs={0}
          placeholder={t("Admin.Returns.searchPlaceholder")}
        />
        {!loading && !error && (
          <span className="tabular text-sm text-muted-foreground" aria-live="polite">
            {trimmedSearch
              ? resultCountText(t, locale, RETURNS_RESULT_KEYS, count, trimmedSearch)
              : t("Admin.Returns.totalCount").replace("{count}", String(count))}
          </span>
        )}
      </div>
      {error && <Notice tone="danger">{t("Admin.Returns.loadFailed")}</Notice>}
      {loading ? (
        <div role="status" aria-label={t("Admin.Common.loading")} className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}</div>
      ) : rows.length === 0 && !error ? (
        <EmptyState
          variant="muted"
          message={trimmedSearch ? t("Admin.Returns.noneForSearch").replace("{query}", trimmedSearch) : t("Admin.Returns.none")}
        />
      ) : rows.length > 0 ? (
        <>
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
            {rows.map((r) => (
              <li key={r.id} className="d-rise relative flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 transition-colors duration-[120ms] hover:bg-muted/60 md:px-5">
                <div className="min-w-48 flex-1">
                  <Link href={`/admin/returns/${r.id}`} className="tabular font-semibold text-ink after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring">
                    {t("Admin.Returns.number").replace("{n}", String(r.return_number))}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {r.source === "counter_sale"
                      ? t("Admin.Returns.fromSale").replace("{n}", String(r.sale_number ?? ""))
                      : t("Admin.Returns.fromOrder").replace("{id}", `#${orderNo({ id: r.order_id ?? "", order_number: r.order_number })}`)}
                    {" · "}{formatDateTime(r.created_at)}
                  </p>
                </div>
                <Money value={r.refund_total} className="font-semibold text-ink" />
                <Badge variant={RETURN_TONE[r.status]}>{t(STATUS_LABEL[r.status])}</Badge>
              </li>
            ))}
          </ul>
          <Pagination
            page={page}
            totalPages={totalPages}
            buildHref={(p) => buildAdminListHref("/admin/returns", rawSearch, { page: p })}
          />
        </>
      ) : null}
    </div>
  );
}
