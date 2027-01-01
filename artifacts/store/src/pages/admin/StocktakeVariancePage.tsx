import { useState, useEffect, useCallback, useRef } from "react";
import { useLocation } from "wouter";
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
import {
  buildOpeningCosts,
  hasUnsavedOpeningCosts as hasUnsavedCosts,
  initialCostInputs,
  initialFreeInputs,
  missingOpeningCost,
  readOpeningCostsFailure,
  type FreeInputs,
} from "./stocktake-variance/opening-costs";
import { Notice } from "@/components/ui/notice";
import { OrdersLeftShortText, ordersLeftShortMessage, useOrdersLeftShort } from "@/components/admin/order-desk/OrdersLeftShort";
import { stocktakeStockChanges } from "./stocktake-variance/stock-changes";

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
  const [freeInputs, setFreeInputs] = useState<FreeInputs>({});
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
        setCostInputs(initialCostInputs(res.items));
        setFreeInputs(initialFreeInputs(res.items));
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
  // #441: the open orders this posting leaves without stock, named on the page and in the confirm question.
  const { orders: leftShort, status: leftShortStatus } = useOrdersLeftShort(stocktakeStockChanges(data, uncounted.state.items));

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

    const built = buildOpeningCosts(data.items, costInputs, freeInputs);
    if (!built.ok) {
      const key = built.reason === "invalid" ? "Admin.Stocktakes.openingCostInvalid" : "Admin.Stocktakes.openingCostZeroNeedsTick";
      setErrorMsg(t(key).replace("{name}", titleOf(built.item)).replace("{sku}", built.item.sku || built.item.variant_id.slice(0, 8)));
      return;
    }
    const { costs } = built;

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
      setErrorMsg(readOpeningCostsFailure(err, t, t("Admin.Stocktakes.saveCostsFailed")));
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

  const missingOpeningCostCount = isOpeningDraft ? items.filter(missingOpeningCost).length : 0;
  const hasUnsavedOpeningCosts = isOpeningDraft && hasUnsavedCosts(items, costInputs, freeInputs);

  const handlePost = () => {
    const baseMessage = isFullDraft
      ? t("Admin.Stocktakes.postConfirm")
      : `${t("Admin.Stocktakes.postConfirm")} ${t("Admin.Stocktakes.postConfirmPartial")}`;
    const costMessage =
      isOpeningDraft && missingOpeningCostCount > 0
        ? `${t("Admin.Stocktakes.postConfirmUnvalued").replace("{count}", String(missingOpeningCostCount))} ${baseMessage}`
        : baseMessage;
    const ordersNote =
      leftShortStatus === "ready" && leftShort.length > 0
        ? ordersLeftShortMessage(t, leftShort)
        : leftShortStatus === "failed" || leftShortStatus === "loading"
          ? t("Admin.OrderDesk.ordersLeftShortUnknown")
          : "";
    const message = ordersNote ? `${ordersNote} ${costMessage}` : costMessage;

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
        <Notice tone="danger">{errorMsg}</Notice>
      )}

      {costSavedMsg && (
        <div
          role="status"
          aria-live="polite"
          className="p-3 text-sm text-success bg-success/10 border border-success/30 rounded-xl"
        >
          {costSavedMsg}
        </div>
      )}

      {isOpeningDraft && (missingOpeningCostCount > 0 || hasUnsavedOpeningCosts) && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 text-sm text-warning-text bg-warning/10 border border-warning/30 rounded-xl flex items-start gap-2.5"
        >
          <AlertTriangle size={18} className="shrink-0 text-warning mt-0.5" aria-hidden="true" />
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


      {isDraft && leftShort.length > 0 && (
        <Notice tone="warning">
          <OrdersLeftShortText orderLabels={leftShort} />
        </Notice>
      )}
      {isDraft && leftShortStatus === "failed" && <Notice tone="warning">{t("Admin.OrderDesk.ordersLeftShortUnknown")}</Notice>}

      <VarianceKpiCards summary={summary} />

      {isFullDraft && (
        <UncountedList state={uncounted.state} disabled={posting} onConfirmedChange={uncounted.setConfirmed} />
      )}

      {/* R3 Multi-Counter Resolution Section */}
      {conflicts.length > 0 && isDraft && (
        <div className="space-y-3 bg-muted/20 p-5 rounded-2xl border border-border">
          <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Layers size={18} className="text-muted-foreground" />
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
        freeInputs={freeInputs}
        setFreeInputs={setFreeInputs}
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
