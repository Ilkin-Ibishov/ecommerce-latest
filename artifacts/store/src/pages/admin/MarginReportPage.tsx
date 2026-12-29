import { useState, useEffect, useCallback, useRef } from "react";
import { SHOP_UTC_OFFSET_MINUTES } from "@workspace/common";
import { formatAzn } from "@/lib/format-money";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { ShieldAlert, Calendar, AlertTriangle } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { selectCategoryTitles } from "@/lib/queries/admin-reads";
import { getTranslatedField } from "@/lib/utils";
import { MarginKpis, type MarginKpiData } from "@/components/admin/MarginKpis";
import { MarginContributorsTable, type MarginContributor } from "@/components/admin/MarginContributorsTable";
import { MobileRows } from "@/components/admin/MobileRows";
import { marginMobileRow } from "@/components/admin/margin-rows";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { cn } from "@/lib/utils";

import { dButtonVariants } from "@/components/ui/button";
import { controlVariantsD } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
export interface MarginCategoryBreakdown {
  category_id: string | null;
  category_name: string;
  revenue: number;
  cogs: number;
  gross_margin: number;
  margin_percent: number;
  units_sold: number;
  unpriced_units_out: number;
}

export interface MarginReportResponse {
  start_date: string;
  end_date: string;
  total_revenue: number;
  total_cogs: number;
  total_gross_margin: number;
  total_margin_percent: number;
  total_units_sold: number;
  total_unpriced_units: number;
  unpriced_units_out: number;
  total_delivery_service_cost?: number | null;
  variants: MarginContributor[];
  categories: MarginCategoryBreakdown[];
  best_contributors: MarginContributor[];
  worst_contributors: MarginContributor[];
}

export interface ParsedMarginReport {
  kpis: MarginKpiData;
  topContributors: MarginContributor[];
  bottomContributors: MarginContributor[];
  variants: MarginContributor[];
  categories: MarginCategoryBreakdown[];
  unpricedUnitsOut: number;
}

export function parseMarginReportResponse(data: MarginReportResponse): ParsedMarginReport | null {
  const variants = Array.isArray(data.variants) ? data.variants : [];
  const categories = Array.isArray(data.categories) ? data.categories : [];
  const totalRevenue = Number(data.total_revenue ?? 0);
  const totalCogs = Number(data.total_cogs ?? 0);
  const totalGrossMargin = Number(data.total_gross_margin ?? 0);
  const totalMarginPercent = Number(data.total_margin_percent ?? 0);
  const totalUnitsSold = Number(data.total_units_sold ?? 0);
  const unpricedUnitsOut = Number(data.total_unpriced_units ?? data.unpriced_units_out ?? 0);

  const hasSales =
    variants.length > 0 ||
    totalUnitsSold > 0 ||
    unpricedUnitsOut > 0 ||
    totalRevenue !== 0 ||
    totalCogs !== 0;

  if (!hasSales) {
    return null;
  }

  const bestSource =
    Array.isArray(data.best_contributors) && data.best_contributors.length > 0
      ? data.best_contributors
      : [...variants].sort((a, b) => b.gross_margin - a.gross_margin);
  const topContributors = bestSource.filter((v) => v.gross_margin >= 0).slice(0, 5);
  const topIds = new Set(topContributors.map((v) => v.variant_id));

  // Pul audit B3: "least margin" is the lowest margin share, so a cheap item that earns little in total but keeps 60%
  // is not listed as a bad product. Ties go to the smaller margin in AZN; items with no revenue have no share.
  const worstSource =
    variants.length > 0
      ? [...variants].filter((v) => v.revenue > 0)
        .sort((a, b) => a.margin_percent - b.margin_percent || a.gross_margin - b.gross_margin)
      : Array.isArray(data.worst_contributors)
        ? data.worst_contributors
        : [];
  const bottomContributors = worstSource.filter((v) => !topIds.has(v.variant_id)).slice(0, 5);

  return {
    kpis: {
      total_revenue: totalRevenue,
      total_cogs: totalCogs,
      total_gross_margin: totalGrossMargin,
      total_margin_percent: totalMarginPercent,
      total_units_sold: totalUnitsSold,
      total_unpriced_units: unpricedUnitsOut,
      // Left out (a category report) stays left out; null means it could not be read.
      total_delivery_service_cost: data.total_delivery_service_cost === undefined ? undefined
        : data.total_delivery_service_cost === null ? null : Number(data.total_delivery_service_cost),
    },
    topContributors,
    bottomContributors,
    variants,
    categories,
    unpricedUnitsOut,
  };
}

export { SHOP_UTC_OFFSET_MINUTES };

export function formatShopDateInput(
  d: Date = new Date(),
  offsetMinutes: number = SHOP_UTC_OFFSET_MINUTES,
): string {
  const shifted = new Date(d.getTime() + offsetMinutes * 60_000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface MarginDateBounds {
  from: string;
  to: string;
  startIso: string;
  endIso: string;
}

export function buildMarginDateBounds(
  fromDate: string,
  toDate: string,
  offsetMinutes: number = SHOP_UTC_OFFSET_MINUTES,
): MarginDateBounds {
  const [normFrom, normTo] = fromDate <= toDate ? [fromDate, toDate] : [toDate, fromDate];
  const [fy, fm, fd] = normFrom.split("-").map(Number);
  const [ty, tm, td] = normTo.split("-").map(Number);
  const startMs = Date.UTC(fy, fm - 1, fd, 0, 0, 0, 0) - offsetMinutes * 60_000;
  const endMs = Date.UTC(ty, tm - 1, td + 1, 0, 0, 0, 0) - offsetMinutes * 60_000;
  return {
    from: normFrom,
    to: normTo,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

export default function MarginReportPage() {
  const { t, locale } = useI18n();
  const phone = usePhoneLayout(); // Pul audit 2026-12-24: categories as phone rows
  const tRef = useRef(t);
  tRef.current = t;
  const { can, loading: roleLoading } = useAdminRole();
  // #541: GET /admin/reports/margins needs money.view.
  const allowed = can("money.view");

  const [from, setFrom] = useState(() =>
    formatShopDateInput(new Date(Date.now() - 30 * 86_400_000)),
  );
  const [to, setTo] = useState(() => formatShopDateInput(new Date()));
  const [categoryId, setCategoryId] = useState<string>("");
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [report, setReport] = useState<ParsedMarginReport | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const latestFiltersRef = useRef({ from, to, categoryId });
  latestFiltersRef.current = { from, to, categoryId };

  useEffect(() => {
    const supabase = createClient();
    selectCategoryTitles(supabase).then(({ data }) => {
      setCategories((data ?? []).map((c) => ({ id: c.id, name: getTranslatedField(c.category_translations, locale, "title", c.slug) })));
    });
  }, [locale]);

  const runFetch = useCallback(
    async (targetFrom: string, targetTo: string, targetCategoryId: string) => {
      if (!allowed) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      try {
        setLoading(true);
        setLoadError(null);
        const bounds = buildMarginDateBounds(targetFrom, targetTo);
        const params = new URLSearchParams({
          from: bounds.startIso,
          to: bounds.endIso,
        });
        if (targetCategoryId) params.set("category_id", targetCategoryId);
        const data = await adminJson<MarginReportResponse>(
          apiUrl(`/admin/margins?${params.toString()}`),
          { signal: controller.signal },
        );
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        setReport(parseMarginReportResponse(data));
      } catch (err: unknown) {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setReport(null);
        const message =
          err instanceof Error && err.message ? err.message : tRef.current("Admin.Common.error");
        setLoadError(message);
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [allowed],
  );

  useEffect(() => {
    if (!allowed) return;
    const current = latestFiltersRef.current;
    void runFetch(current.from, current.to, current.categoryId);
    return () => {
      abortRef.current?.abort();
    };
  }, [allowed, runFetch]);

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    const bounds = buildMarginDateBounds(from, to);
    if (bounds.from !== from || bounds.to !== to) {
      setFrom(bounds.from);
      setTo(bounds.to);
    }
    void runFetch(bounds.from, bounds.to, categoryId);
  };

  if (roleLoading) {
    return <div className="text-center py-12 text-sm text-muted-foreground">{t("Admin.Common.loading")}</div>;
  }

  if (!allowed) {
    return (
      <div className="max-w-md mx-auto my-12 p-6 rounded-2xl border border-border bg-card text-center space-y-3">
        <ShieldAlert size={36} className="text-destructive mx-auto" />
        <h2 className="text-lg font-bold text-foreground">{t("Admin.Layout.adminAccessRequired")}</h2>
        <p className="text-xs text-muted-foreground">{t("Admin.Margins.ownerOnlyNotice")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <AdminPageHeader
        title={t("Admin.Margins.title")}
        subtitle={t("Admin.Margins.subtitle")}
      />

      <form onSubmit={handleApply} className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Calendar size={16} className="shrink-0 text-muted-foreground" />
          <input
            type="date"
            aria-label={t("Admin.Margins.from")}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={cn(controlVariantsD(), "min-w-0 flex-1 min-h-10 text-sm sm:w-auto sm:flex-none")}
          />
          <span className="text-xs text-muted-foreground">—</span>
          <input
            type="date"
            aria-label={t("Admin.Margins.to")}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={cn(controlVariantsD(), "min-w-0 flex-1 min-h-10 text-sm sm:w-auto sm:flex-none")}
          />
        </div>

        <select
          aria-label={t("Admin.Margins.category")}
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className={cn(controlVariantsD(), "w-full min-h-10 text-sm sm:w-auto")}
        >
          <option value="">{t("Admin.Margins.allCategories")}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>

        <button
          type="submit"
          className={cn(dButtonVariants(), "ml-auto")}
        >
          {t("Admin.Margins.apply")}
        </button>
      </form>

      {loading ? (
        <div className="text-center py-12 text-sm text-muted-foreground">{t("Admin.Common.loading")}</div>
      ) : loadError ? (
        <div
          role="alert"
          className="bg-destructive/10 border border-destructive/30 text-destructive rounded-xl px-5 py-4 flex items-center justify-between gap-4 flex-wrap"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-semibold">{t("Admin.Common.error")}</p>
            <p className="text-xs opacity-90">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => void runFetch(from, to, categoryId)}
            className="px-3 py-1.5 rounded-lg border border-destructive/40 bg-background text-foreground text-xs font-medium hover:bg-muted transition"
          >
            {t("Admin.Common.retry")}
          </button>
        </div>
      ) : report ? (
        <div className="space-y-6">
          {report.unpricedUnitsOut > 0 && (
            <div className="p-4 bg-warning/10 border border-warning/30 text-warning-text rounded-xl text-sm flex items-center gap-3">
              <AlertTriangle size={20} className="shrink-0 text-warning" />
              <div>
                <span className="font-semibold block">
                  {report.unpricedUnitsOut} {t("Admin.Margins.unpricedUnitsNote")}
                </span>
                <span className="text-xs text-muted-foreground block">
                  {t("Admin.Margins.unpricedUnitsExplanation")}
                </span>
              </div>
            </div>
          )}
          <MarginKpis kpis={report.kpis} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <MarginContributorsTable
              title={t("Admin.Margins.topContributors")}
              contributors={report.topContributors}
            />
            <MarginContributorsTable
              title={t("Admin.Margins.bottomContributors")}
              contributors={report.bottomContributors}
            />
          </div>

          {report.categories.length > 0 && (
            <div className="rounded-2xl border border-border bg-card overflow-hidden space-y-3 p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-sm text-foreground">{t("Admin.Nav.categories")}</h3>
                <span className="text-xs text-muted-foreground">{report.categories.length}</span>
              </div>
              {phone ? (
                <MobileRows rows={report.categories} getRowKey={(c) => c.category_id ?? c.category_name ?? ""} label={t("Admin.Nav.categories")}
                  render={(c) => marginMobileRow(t, c.category_id === null ? t("Admin.Margins.uncategorized") : (c.category_name ?? ""), c)} />
              ) : (
              <div className="admin-scroll-x overflow-x-auto">
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2">{t("Admin.Margins.category")}</th>
                      <th scope="col" className="px-3 py-2 text-right">{t("Admin.Margins.unitsSold")}</th>
                      <th scope="col" className="px-3 py-2 text-right">{t("Admin.Margins.revenue")}</th>
                      <th scope="col" className="px-3 py-2 text-right">{t("Admin.Margins.cogs")}</th>
                      <th scope="col" className="px-3 py-2 text-right">{t("Admin.Margins.margin")}</th>
                      <th scope="col" className="px-3 py-2 text-right">{t("Admin.Margins.marginPercent")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular">
                    {report.categories.map((cat) => {
                      const pos = cat.gross_margin >= 0;
                      return (
                        <tr key={cat.category_id ?? cat.category_name} className="hover:bg-muted/20 transition">
                          <td className="px-3 py-2 font-sans font-medium text-foreground">{cat.category_id === null ? t("Admin.Margins.uncategorized") : cat.category_name}</td>
                          <td className="px-3 py-2 text-right text-foreground">{cat.units_sold}</td>
                          <td className="px-3 py-2 text-right text-foreground">{formatAzn(cat.revenue)}</td>
                          <td className="px-3 py-2 text-right text-muted-foreground">{formatAzn(cat.cogs)}</td>
                          <td className={`px-3 py-2 text-right font-semibold ${
                            pos ? "text-success" : "text-destructive"
                          }`}>
                            {formatAzn(cat.gross_margin)}
                          </td>
                          <td className={`px-3 py-2 text-right font-semibold ${
                            pos ? "text-success" : "text-destructive"
                          }`}>
                            {Number(cat.cogs) <= 0 && Number(cat.revenue) > 0 ? (
                              <span title={t("Admin.Margins.costMissing")} className="text-muted-foreground">—</span>
                            ) : (
                              `${Number(cat.margin_percent).toFixed(1)}%`
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}
            </div>
          )}

          <MarginContributorsTable
            title={t("Admin.Nav.products")}
            contributors={report.variants}
            sortable
            pageSize={20}
          />
        </div>
      ) : (
        <EmptyState variant="muted" message={t("Admin.Margins.empty")} />
      )}
    </div>
  );
}
