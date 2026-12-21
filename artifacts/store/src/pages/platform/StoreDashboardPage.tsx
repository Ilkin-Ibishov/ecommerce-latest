/**
 * Platform store list, board 44 "Platforma idarəsi" (design D): title with a short summary, state
 * filter chips, one row per store, and a side panel for the selected store (StoreSidePanel). The
 * filter stays in the address (?subscription_status=) and the page in ?page=, as before.
 */
import { useCallback, useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { Pagination } from "@/components/admin/Pagination";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import { StoreSidePanel } from "@/components/platform/StoreSidePanel";
import { D_PANEL_MUTED, dChip } from "@/lib/design/d-classes";
import { formatAzn } from "@/lib/format-money";
import { loadPending } from "@/lib/platform/plan-payments";
import { SUBSCRIPTION_STATUSES, fetchStores, metricsOf, storeState, type StoreListRow } from "@/lib/platform/stores";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;
const GRID = "grid grid-cols-[minmax(0,1fr)_110px_130px_80px_110px] items-center gap-3";

function useClaimCount(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    loadPending()
      .then((rows) => live && setN(rows.filter((r) => r.status === "claimed").length))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return n;
}

function StoreDashboardView({ subscriptionStatus }: { subscriptionStatus: string }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<string | null>(null);
  const claims = useClaimCount();

  const fetcher = useCallback(
    (args: { offset: number; limit: number; signal: AbortSignal }) =>
      fetchStores(
        { page: Math.floor(args.offset / args.limit) + 1, pageSize: args.limit, subscriptionStatus },
        args.signal,
      ),
    [subscriptionStatus],
  );

  const { rows, count, loading, error, page, totalPages, refetch } = useAdminList<StoreListRow>({
    fetcher,
    basePath: "/platform",
    pageSize: PAGE_SIZE,
  });

  // Open the first store when nothing is picked yet, or the picked one left the list.
  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => r.id === selected)) setSelected(rows[0].id);
  }, [rows, selected]);

  const buildHref = (p: number) => {
    const ps = new URLSearchParams();
    if (p > 1) ps.set("page", String(p));
    if (subscriptionStatus) ps.set("subscription_status", subscriptionStatus);
    const qs = ps.toString();
    return `/platform${qs ? `?${qs}` : ""}`;
  };

  const summary = [
    t("PlatformConsole.stores.summary").replace("{count}", String(count)),
    claims > 0 ? t("PlatformConsole.stores.waiting").replace("{count}", String(claims)) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section className="flex min-w-0 flex-col gap-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <h1 className="m-0 text-[30px] font-semibold tracking-[-0.03em]">{t("PlatformConsole.stores.title")}</h1>
            <span className="text-sm text-muted-foreground">{summary}</span>
          </div>
          <Link href="/platform/stores/new" className={dButtonVariants({ variant: "outline" })}>
            {t("PlatformConsole.stores.create")}
          </Link>
        </header>

        <nav aria-label={t("PlatformConsole.stores.filters")} className="flex flex-wrap gap-1.5">
          <Link href="/platform" className={dChip(!subscriptionStatus)} aria-current={!subscriptionStatus ? "page" : undefined}>
            {t("Platform.dashboard.filterAll")}
          </Link>
          {SUBSCRIPTION_STATUSES.map((s) => (
            <Link
              key={s}
              href={`/platform?subscription_status=${s}`}
              className={dChip(subscriptionStatus === s)}
              aria-current={subscriptionStatus === s ? "page" : undefined}
            >
              {t(`PlatformConsole.state.${s}`)}
            </Link>
          ))}
        </nav>

        {error && <Notice tone="danger">{t("PlatformConsole.stores.loadFailed")}</Notice>}

        <div className="overflow-x-auto">
          <div className="min-w-[620px]">
            <div className={cn(GRID, "px-2.5 pb-1.5 text-xs text-muted-foreground")} aria-hidden="true">
              <span>{t("PlatformConsole.stores.colStore")}</span>
              <span>{t("PlatformConsole.stores.colPlan")}</span>
              <span>{t("PlatformConsole.stores.colState")}</span>
              <span className="text-right">{t("PlatformConsole.stores.colOrders")}</span>
              <span className="text-right">{t("PlatformConsole.stores.colRevenue")}</span>
            </div>
            <ul className="d-stagger border-t border-border" aria-busy={loading}>
              {loading && rows.length === 0 && (
                <li className="px-2.5 py-4 text-sm text-muted-foreground">{t("PlatformConsole.stores.loading")}</li>
              )}
              {!loading && !error && rows.length === 0 && (
                <li className="px-2.5 py-4 text-sm text-muted-foreground">{t("PlatformConsole.stores.empty")}</li>
              )}
              {rows.map((row) => {
                const state = storeState(row);
                const metrics = metricsOf(row);
                const picked = row.id === selected;
                return (
                  <li key={row.id} className="d-rise border-b border-border">
                    <button
                      type="button"
                      onClick={() => setSelected(row.id)}
                      aria-pressed={picked}
                      className={cn(
                        GRID,
                        "min-h-14 w-full px-2.5 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        picked && "bg-secondary",
                      )}
                    >
                      <strong className="truncate font-semibold">{row.name}</strong>
                      <span>{row.plan ?? t("PlatformConsole.stores.noPlan")}</span>
                      <span>
                        <Badge variant={state.tone}>{t(`PlatformConsole.state.${state.key}`)}</Badge>
                      </span>
                      <span className="text-right tabular-nums">{metrics?.order_count ?? "—"}</span>
                      <span className="text-right tabular-nums">{metrics ? formatAzn(metrics.revenue_total) : "—"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        <Pagination page={page} totalPages={totalPages} buildHref={buildHref} />
      </section>

      <aside className={cn(D_PANEL_MUTED, "d-fade p-5 md:p-5 lg:sticky lg:top-6")}>
        {selected ? (
          <StoreSidePanel storeId={selected} onChanged={refetch} />
        ) : (
          <p className="text-sm text-muted-foreground">{t("PlatformConsole.panel.pick")}</p>
        )}
      </aside>
    </div>
  );
}

export default function StoreDashboardPage() {
  const search = useSearch();
  const subscriptionStatus = new URLSearchParams(search).get("subscription_status") ?? "";
  return <StoreDashboardView key={subscriptionStatus} subscriptionStatus={subscriptionStatus} />;
}
