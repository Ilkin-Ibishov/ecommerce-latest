import { useState, useEffect, useCallback, useRef } from "react";
import { Link, useLocation } from "wouter";
import { AlertTriangle, Layers } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { getTranslatedField } from "@/lib/utils";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { StocktakeResolutionCard } from "@/components/admin/StocktakeResolutionCard";
import type { StocktakeVarianceResponse, VarianceItemResponse } from "./stocktake-variance/types";
import { VarianceHeader } from "./stocktake-variance/VarianceHeader";
import { VarianceKpiCards } from "./stocktake-variance/VarianceKpiCards";
import { VarianceTable } from "./stocktake-variance/VarianceTable";
import { UncountedList } from "./stocktake-variance/UncountedList";
import { useUncounted } from "./stocktake-variance/useUncounted";
import { postStocktakeInit, readPostFailure, uncountedBlocksPost } from "./stocktake-variance/uncounted";

export { formatLocalTime } from "./stocktake-variance/types";
export type { StocktakeVarianceResponse, VarianceItemResponse } from "./stocktake-variance/types";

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

  // S4: a full count's "0 sayılacaq" list; posting waits for the owner's tick (AC 20).
  const isFullDraft = Boolean(data?.stocktake.is_full && data.stocktake.status === "draft");
  const uncounted = useUncounted(id, isFullDraft, t("Admin.StocktakeScope.uncountedLoadFailed"));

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
          await adminJson<{ success: boolean }>(
            apiUrl(`/admin/stocktakes/${id}/post`),
            postStocktakeInit(isFullDraft, uncounted.state.items),
          );
          setLocation("/admin/stocktakes");
        } catch (err: unknown) {
          const failure = readPostFailure(err, t, t("Admin.Stocktakes.postFailed"));
          if (failure.kind === "list_changed") uncounted.replaceItems(failure.items);
          setErrorMsg(failure.message);
        } finally {
          setPosting(false);
        }
      },
    });
  };


  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      <VarianceHeader
        stocktake={stocktake}
        hasItems={items.length > 0}
        isDraft={isDraft}
        isOpeningDraft={isOpeningDraft}
        posting={posting}
        savingCosts={savingCosts}
        postDisabledByState={
          summary.unresolved_conflicts_count > 0 || hasUnsavedOpeningCosts || (isFullDraft && uncountedBlocksPost(uncounted.state))
        }
        onDiscard={handleDiscardDraft}
        onSaveCosts={() => void handleSaveOpeningCosts()}
        onPost={handlePost}
      />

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


      <VarianceKpiCards summary={summary} />

      {isFullDraft && (
        <UncountedList state={uncounted.state} disabled={posting} onConfirmedChange={uncounted.setConfirmed} />
      )}

      {/* R3 Multi-Counter Resolution Section */}
      {conflicts.length > 0 && isDraft && (
        <div className="space-y-3 bg-muted/20 p-5 rounded-2xl border border-border">
          <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Layers size={18} className="text-brand" />
            {t("Admin.Stocktakes.multiCounter").replace("{count}", String(conflicts.length))}
          </h2>
          <div className="space-y-3">
            {conflicts.map((c) => (
              <StocktakeResolutionCard key={c.variant_id} item={c} onResolve={handleResolve} />
            ))}
          </div>
        </div>
      )}


      <VarianceTable
        items={items}
        isOpeningDraft={isOpeningDraft}
        savingCosts={savingCosts}
        costInputs={costInputs}
        setCostInputs={setCostInputs}
        setCostSavedMsg={setCostSavedMsg}
        titleOf={titleOf}
        onSubmit={handleSaveOpeningCosts}
        varianceSearch={varianceSearch}
        setVarianceSearch={setVarianceSearch}
        onlyDiscrepancies={onlyDiscrepancies}
        setOnlyDiscrepancies={setOnlyDiscrepancies}
      />

      <ConfirmDialog
        {...dialogProps}
        confirmLabel={t("Admin.Common.confirm")}
        cancelLabel={t("Admin.Common.cancel")}
      />
    </div>
  );
}
