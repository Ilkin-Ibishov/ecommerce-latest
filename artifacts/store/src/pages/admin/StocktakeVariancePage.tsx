import { useState, useEffect, useCallback, useRef } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  TrendingDown,
  ShieldAlert,
  Layers,
  Save,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { getTranslatedField } from "@/lib/utils";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { StocktakeResolutionCard } from "@/components/admin/StocktakeResolutionCard";

interface VarianceContributingLine {
  id: string;
  stocktake_id: string;
  variant_id: string;
  counter_id: string;
  counter_name: string | null;
  counted_quantity: number;
  location_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface VarianceItemResponse {
  variant_id: string;
  sku: string | null;
  product_title: string;
  product_translations?: Array<{ lang_code: string; title: string }>;
  category_name: string | null;
  scan_count: number;
  resolution_status: string;
  counted_quantity: number;
  snapshot_on_hand: number;
  current_on_hand: number;
  variance_quantity: number;
  unit_cost: number;
  opening_unit_cost: number | null;
  variance_value: number;
  is_unvalued: boolean;
  has_interleaved_movements: boolean;
  interleaved_window?: { start: string; end: string } | null;
  contributing_lines: VarianceContributingLine[];
}

export interface StocktakeVarianceResponse {
  stocktake: {
    id: string;
    stocktake_number: string;
    title: string;
    status: "draft" | "posted" | "cancelled";
    is_opening_count: boolean;
    posting_date: string | null;
    notes: string | null;
  };
  items: VarianceItemResponse[];
  summary: {
    shrinkage_value: number;
    unvalued_shrinkage_units: number;
    total_items_counted: number;
    discrepant_items_count: number;
    uncounted_variants_count: number;
    unresolved_conflicts_count: number;
  };
}

export function formatLocalTime(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 16);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

interface StocktakeVariancePageProps {
  id: string;
}

export default function StocktakeVariancePage({ id }: StocktakeVariancePageProps) {
  const { t, locale } = useI18n();
  const tRef = useRef(t); // keeps fetchVariance stable across provider re-renders
  tRef.current = t;
  const titleOf = (it: VarianceItemResponse) =>
    getTranslatedField(it.product_translations, locale, "title", it.product_title);
  const [, setLocation] = useLocation();
  const { confirm, dialogProps } = useConfirm();

  const [data, setData] = useState<StocktakeVarianceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const [varianceSearch, setVarianceSearch] = useState("");
  const [onlyDiscrepancies, setOnlyDiscrepancies] = useState(false);
  const [savingCosts, setSavingCosts] = useState(false);
  const [costInputs, setCostInputs] = useState<Record<string, string>>({});
  const [costSavedMsg, setCostSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchVariance = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const res = await adminJson<StocktakeVarianceResponse>(
        apiUrl(`/admin/stocktakes/${id}/variance`),
      );
      setData(res);
      if (res?.stocktake?.is_opening_count && Array.isArray(res.items)) {
        const nextInputs: Record<string, string> = {};
        for (const item of res.items) {
          nextInputs[item.variant_id] =
            item.opening_unit_cost != null ? String(item.opening_unit_cost) : "";
        }
        setCostInputs(nextInputs);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : tRef.current("Admin.Stocktakes.varianceLoadFailed"));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchVariance();
  }, [fetchVariance]);

  const handleResolve = async (
    variantId: string,
    resolutionType: "sum" | "override",
    chosenLineId?: string,
    resolvedQty?: number,
  ) => {
    try {
      setErrorMsg(null);
      await adminJson<{ success: boolean }>(apiUrl(`/admin/stocktakes/${id}/resolve`), {
        method: "POST",
        body: JSON.stringify({
          variant_id: variantId,
          resolution_type: resolutionType,
          chosen_line_id: chosenLineId,
          resolved_quantity: resolvedQty,
        }),
      });
      await fetchVariance();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t("Admin.Stocktakes.resolveFailed"));
    }
  };

  const handleSaveOpeningCosts = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!data) return;

    const costs: Array<{ variant_id: string; opening_unit_cost: number }> = [];
    for (const item of data.items) {
      const raw = (costInputs[item.variant_id] ?? "").trim();
      if (raw === "") continue;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setErrorMsg(
          t("Admin.Stocktakes.openingCostInvalid").replace("{name}", titleOf(item)).replace("{sku}", item.sku || item.variant_id.slice(0, 8)),
        );
        return;
      }
      costs.push({ variant_id: item.variant_id, opening_unit_cost: parsed });
    }

    setSavingCosts(true);
    setErrorMsg(null);
    setCostSavedMsg(null);
    try {
      await adminJson<{ success: boolean; count: number }>(apiUrl(`/admin/stocktakes/${id}/opening-costs`), {
        method: "POST",
        body: JSON.stringify({ costs }),
      });
      await fetchVariance();
      setCostSavedMsg(t("Admin.Stocktakes.openingCostsSaved").replace("{count}", String(costs.length)));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t("Admin.Stocktakes.saveCostsFailed"));
    } finally {
      setSavingCosts(false);
    }
  };

  const handleDiscardDraft = () => {
    if (!data) return;
    confirm({
      title: t("Admin.Common.delete"),
      message: t("Admin.Stocktakes.discardMessage").replace("{number}", data.stocktake.stocktake_number).replace("{title}", data.stocktake.title),
      destructive: true,
      onConfirm: async () => {
        setPosting(true);
        setErrorMsg(null);
        try {
          await adminJson<{ success: boolean }>(apiUrl(`/admin/stocktakes/${id}`), { method: "DELETE" });
          setLocation("/admin/stocktakes");
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : t("Admin.Stocktakes.discardFailed"));
        } finally {
          setPosting(false);
        }
      },
    });
  };

  if (loading) {
    return <div className="p-12 text-center text-muted-foreground">{t("Admin.Stocktakes.loadingVariance")}</div>;
  }
  if (!data) {
    return <div className="p-12 text-center text-destructive">{errorMsg || t("Admin.Stocktakes.notFound")}</div>;
  }

  const { stocktake, items, summary } = data;
  const conflicts = items.filter((it) => it.scan_count > 1);
  const isDraft = stocktake.status === "draft";
  const isOpeningDraft = Boolean(stocktake.is_opening_count && isDraft);

  const missingOpeningCostCount = isOpeningDraft
    ? items.filter((it) => it.opening_unit_cost == null).length
    : 0;

  const hasUnsavedOpeningCosts = isOpeningDraft
    ? items.some((it) => {
        const saved = it.opening_unit_cost != null ? String(it.opening_unit_cost) : "";
        return (costInputs[it.variant_id] ?? "") !== saved;
      })
    : false;

  const handlePost = () => {
    const baseMessage = t("Admin.Stocktakes.postConfirm");
    const message =
      isOpeningDraft && missingOpeningCostCount > 0
        ? `${t("Admin.Stocktakes.postConfirmUnvalued").replace("{count}", String(missingOpeningCostCount))} ${baseMessage}`
        : baseMessage;

    confirm({
      title: t("Admin.Stocktakes.postStocktake"),
      message,
      destructive: isOpeningDraft && missingOpeningCostCount > 0,
      onConfirm: async () => {
        setPosting(true);
        setErrorMsg(null);
        try {
          await adminJson<{ success: boolean }>(apiUrl(`/admin/stocktakes/${id}/post`), { method: "POST" });
          setLocation("/admin/stocktakes");
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : t("Admin.Stocktakes.postFailed"));
        } finally {
          setPosting(false);
        }
      },
    });
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <Link href="/admin/stocktakes" className="p-2 -ml-2 rounded-lg text-muted-foreground hover:bg-muted">
            <ArrowLeft size={20} />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-foreground">{stocktake.title}</h1>
              {stocktake.is_opening_count && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  <Sparkles size={12} /> {t("Admin.Stocktakes.openingCount")}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground font-mono mt-0.5">{stocktake.stocktake_number}</p>
          </div>
        </div>

        {isDraft && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleDiscardDraft}
              disabled={posting || savingCosts}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-destructive/40 text-destructive text-xs font-medium hover:bg-destructive/10 disabled:opacity-50"
            >
              <Trash2 size={14} /> {t("Admin.Common.delete")}
            </button>
            {isOpeningDraft && items.length > 0 && (
              <button
                type="button"
                onClick={() => void handleSaveOpeningCosts()}
                disabled={savingCosts || posting}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-primary text-primary font-semibold text-sm hover:bg-primary/10 disabled:opacity-50"
              >
                <Save size={16} />
                {savingCosts ? t("Admin.Common.saving") : t("Admin.Common.save")}
              </button>
            )}
            <button
              type="button"
              onClick={handlePost}
              disabled={
                posting ||
                savingCosts ||
                summary.unresolved_conflicts_count > 0 ||
                hasUnsavedOpeningCosts
              }
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground font-bold text-sm hover:opacity-90 disabled:opacity-50 shadow-md"
            >
              <CheckCircle2 size={18} />
              {posting ? t("Admin.Stocktakes.posting") : t("Admin.Stocktakes.postStocktake")}
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div role="alert" aria-live="polite" className="p-4 text-sm text-destructive bg-destructive/10 rounded-xl">
          {errorMsg}
        </div>
      )}

      {costSavedMsg && (
        <div
          role="status"
          aria-live="polite"
          className="p-3 text-sm text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl"
        >
          {costSavedMsg}
        </div>
      )}

      {isOpeningDraft && (missingOpeningCostCount > 0 || hasUnsavedOpeningCosts) && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 text-sm text-amber-800 dark:text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-start gap-2.5"
        >
          <AlertTriangle size={18} className="shrink-0 text-amber-600 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            {missingOpeningCostCount > 0 && (
              <p>
                {t("Admin.Stocktakes.missingCostNotice").replace("{count}", String(missingOpeningCostCount))}
              </p>
            )}
            {hasUnsavedOpeningCosts && (
              <p className="text-xs">
                {t("Admin.Stocktakes.saveCostsFirst")}
              </p>
            )}
          </div>
        </div>
      )}

      {/* KPI Cards: §8 Shrinkage in Manat & §7.3 Unvalued units */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 bg-card border border-border rounded-xl shadow-sm space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase">
            <TrendingDown size={16} className="text-destructive" />
            <span>{t("Admin.Stocktakes.shrinkage")}</span>
          </div>
          <div className="text-2xl font-bold text-foreground font-mono">
            {summary.shrinkage_value.toFixed(2)} ₼
          </div>
          <p className="text-[11px] text-muted-foreground">Loss valued at weighted-avg cost</p>
        </div>

        <div
          className={`p-5 rounded-xl border shadow-sm space-y-1 ${
            summary.unvalued_shrinkage_units > 0
              ? "bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200"
              : "bg-card border-border"
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-semibold uppercase">
            <ShieldAlert size={16} className="text-amber-500" />
            <span>{t("Admin.Stocktakes.unvaluedShrinkage")}</span>
          </div>
          <div className="text-2xl font-bold font-mono">{summary.unvalued_shrinkage_units} units</div>
          <p className="text-[11px] opacity-80">Missing items with 0 ₼ cost basis</p>
        </div>

        <div className="p-5 bg-card border border-border rounded-xl shadow-sm space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase">
            <span>{t("Admin.Stocktakes.coverage")}</span>
          </div>
          <div className="text-2xl font-bold text-foreground font-mono">
            {t("Admin.Stocktakes.countedKpi").replace("{count}", String(summary.total_items_counted))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t("Admin.Stocktakes.uncountedKpi").replace("{count}", String(summary.uncounted_variants_count))}
          </p>
        </div>

        <div className="p-5 bg-card border border-border rounded-xl shadow-sm space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase">
            <Layers size={16} className="text-primary" />
            <span>{t("Admin.Stocktakes.conflicts")}</span>
          </div>
          <div
            className={`text-2xl font-bold font-mono ${
              summary.unresolved_conflicts_count > 0 ? "text-amber-500" : "text-emerald-500"
            }`}
          >
            {summary.unresolved_conflicts_count}
          </div>
          <p className="text-[11px] text-muted-foreground">Duplicate scan collisions</p>
        </div>
      </div>

      {/* R3 Multi-Counter Resolution Section */}
      {conflicts.length > 0 && isDraft && (
        <div className="space-y-3 bg-muted/20 p-5 rounded-2xl border border-border">
          <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Layers size={18} className="text-primary" />
            {t("Admin.Stocktakes.multiCounter").replace("{count}", String(conflicts.length))}
          </h2>
          <div className="space-y-3">
            {conflicts.map((c) => (
              <StocktakeResolutionCard key={c.variant_id} item={c} onResolve={handleResolve} />
            ))}
          </div>
        </div>
      )}

      {/* Discrepancy Table sorted by value */}
      <form
        onSubmit={handleSaveOpeningCosts}
        className="bg-card border border-border rounded-xl overflow-hidden shadow-sm"
      >
        <div className="px-5 py-3.5 border-b border-border bg-muted/30 flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-sm">
            {t("Admin.Stocktakes.discrepancies")} ({t("Admin.Stocktakes.sortedByValue")})
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={varianceSearch}
              onChange={(e) => setVarianceSearch(e.target.value)}
              placeholder={t("Admin.Common.search")}
              aria-label={t("Admin.Common.search")}
              className="px-2.5 py-1 rounded-lg border border-border bg-background text-xs w-44 focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyDiscrepancies}
                onChange={(e) => setOnlyDiscrepancies(e.target.checked)}
                className="w-3.5 h-3.5"
              />
              <span>{t("Admin.Stocktakes.onlyDiscrepancies")}</span>
            </label>
          </div>
          {isOpeningDraft && items.length > 0 && (
            <button
              type="submit"
              disabled={savingCosts}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              <Save size={13} />
              {savingCosts ? t("Admin.Common.saving") : t("Admin.Common.save")}
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-xs font-semibold text-muted-foreground border-b border-border uppercase">
              <tr>
                <th className="px-4 py-3">{t("Admin.Stocktakes.colProduct")}</th>
                <th className="px-4 py-3">{t("Admin.Stocktakes.colCounted")}</th>
                <th className="px-4 py-3">{t("Admin.Stocktakes.colSnapshot")}</th>
                <th className="px-4 py-3">{t("Admin.Stocktakes.colVariance")}</th>
                <th className="px-4 py-3">{t("Admin.Receipts.unitCost")}</th>
                <th className="px-4 py-3 text-right">{t("Admin.Stocktakes.colValue")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items
                .filter((it) => {
                  if (onlyDiscrepancies && it.variance_quantity === 0) return false;
                  if (varianceSearch.trim()) {
                    const q = varianceSearch.trim().toLowerCase();
                    return (
                      it.product_title.toLowerCase().includes(q) ||
                      (it.sku?.toLowerCase().includes(q) ?? false)
                    );
                  }
                  return true;
                })
                .map((it) => {
                const missingCost = isOpeningDraft && it.opening_unit_cost == null;
                return (
                  <tr
                    key={it.variant_id}
                    className={missingCost ? "bg-amber-500/5 hover:bg-amber-500/10" : "hover:bg-muted/20"}
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-foreground">{titleOf(it)}</div>
                      <div className="text-xs font-mono text-muted-foreground flex items-center gap-2">
                        <span>{it.sku || t("Admin.Stocktakes.noSku")}</span>
                        {it.has_interleaved_movements && (
                          <span className="text-[10px] bg-amber-500/10 text-amber-600 px-1.5 py-0.5 rounded font-sans">
                            ⚠️ {t("Admin.Stocktakes.tradeDuringCount").replace("{from}", formatLocalTime(it.interleaved_window?.start)).replace("{to}", formatLocalTime(it.interleaved_window?.end))}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-foreground">{it.counted_quantity}</td>
                    <td className="px-4 py-3 text-muted-foreground">{it.snapshot_on_hand}</td>
                    <td className="px-4 py-3 font-bold">
                      <span
                        className={
                          it.variance_quantity < 0
                            ? "text-destructive"
                            : it.variance_quantity > 0
                              ? "text-emerald-500"
                              : "text-muted-foreground"
                        }
                      >
                        {it.variance_quantity > 0 ? `+${it.variance_quantity}` : it.variance_quantity}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground font-mono">
                      {isOpeningDraft ? (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="number"
                            name={`opening_cost_${it.variant_id}`}
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            placeholder="0.00"
                            aria-label={`${t("Admin.Receipts.unitCost")} ${titleOf(it)}`}
                            aria-invalid={missingCost || undefined}
                            value={costInputs[it.variant_id] ?? ""}
                            onChange={(e) => {
                              setCostInputs((prev) => ({
                                ...prev,
                                [it.variant_id]: e.target.value,
                              }));
                              setCostSavedMsg(null);
                            }}
                            className={`w-24 px-2 py-1 text-right text-xs font-mono bg-background border rounded focus:outline-none focus:ring-1 focus:ring-primary ${
                              missingCost ? "border-amber-500" : "border-border"
                            }`}
                          />
                          <span className="text-xs">₼</span>
                        </div>
                      ) : it.is_unvalued ? (
                        <span className="text-amber-500 text-xs">{t("Admin.Stocktakes.unvalued")}</span>
                      ) : (
                        `${it.unit_cost.toFixed(2)} ₼`
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold">
                      <span
                        className={
                          it.variance_value < 0
                            ? "text-destructive"
                            : it.variance_value > 0
                              ? "text-emerald-500"
                              : "text-muted-foreground"
                        }
                      >
                        {it.variance_value > 0
                          ? `+${it.variance_value.toFixed(2)}`
                          : it.variance_value.toFixed(2)}{" "}
                        ₼
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </form>

      <ConfirmDialog
        {...dialogProps}
        confirmLabel={t("Admin.Common.confirm")}
        cancelLabel={t("Admin.Common.cancel")}
      />
    </div>
  );
}
