import { type Dispatch, type SetStateAction } from "react";
import { Save } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatLocalTime, type VarianceItemResponse } from "./types";
import { OpeningCostCell } from "./OpeningCostCell";
import { missingOpeningCost, type FreeInputs } from "./opening-costs";
import { cn } from "@/lib/utils";

import { dButtonVariants } from "@/components/ui/button";
import { controlVariantsD } from "@/components/ui/input";
interface Props {
  items: VarianceItemResponse[];
  isOpeningDraft: boolean;
  savingCosts: boolean;
  costInputs: Record<string, string>;
  setCostInputs: Dispatch<SetStateAction<Record<string, string>>>;
  freeInputs: FreeInputs;
  setFreeInputs: Dispatch<SetStateAction<FreeInputs>>;
  setCostSavedMsg: (msg: string | null) => void;
  titleOf: (it: VarianceItemResponse) => string;
  onSubmit: (e?: React.FormEvent) => void;
  varianceSearch: string;
  setVarianceSearch: (value: string) => void;
  onlyDiscrepancies: boolean;
  setOnlyDiscrepancies: (value: boolean) => void;
}

/** Discrepancy Table sorted by value */
export function VarianceTable({
  items,
  isOpeningDraft,
  savingCosts,
  costInputs,
  setCostInputs,
  freeInputs,
  setFreeInputs,
  setCostSavedMsg,
  titleOf,
  onSubmit,
  varianceSearch,
  setVarianceSearch,
  onlyDiscrepancies,
  setOnlyDiscrepancies,
}: Props) {
  const { t } = useI18n();

  return (
    <form
      onSubmit={onSubmit}
      className="overflow-hidden border-t border-border"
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
            className={cn(controlVariantsD(), "w-44")}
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
            className={dButtonVariants()}
          >
            <Save size={13} />
            {savingCosts ? t("Admin.Common.saving") : t("Admin.Common.save")}
          </button>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="admin-cards w-full text-left text-sm">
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
              const missingCost = isOpeningDraft && missingOpeningCost(it);
              return (
                <tr
                  key={it.variant_id}
                  className={missingCost ? "bg-warning/10 hover:bg-warning/10" : "hover:bg-muted/20"}
                >
                  <td data-label="" className="px-4 py-3">
                    <div>
                      <div className="font-semibold text-foreground">{titleOf(it)}</div>
                      <div className="text-xs font-mono text-muted-foreground flex flex-wrap items-center gap-x-2">
                        <span>{it.sku || t("Admin.Stocktakes.noSku")}</span>
                        {it.has_interleaved_movements && (
                          <span className="text-[10px] bg-warning/10 text-warning-text px-1.5 py-0.5 rounded font-sans">
                            ⚠️ {t("Admin.Stocktakes.tradeDuringCount").replace("{from}", formatLocalTime(it.interleaved_window?.start)).replace("{to}", formatLocalTime(it.interleaved_window?.end))}
                          </span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td data-label={t("Admin.Stocktakes.colCounted")} className="px-4 py-3 font-semibold text-foreground">{it.counted_quantity}</td>
                  <td data-label={t("Admin.Stocktakes.colSnapshot")} className="px-4 py-3 text-muted-foreground">{it.snapshot_on_hand}</td>
                  <td data-label={t("Admin.Stocktakes.colVariance")} className="px-4 py-3 font-bold">
                    <span
                      className={
                        it.variance_quantity < 0
                          ? "text-destructive"
                          : it.variance_quantity > 0
                            ? "text-success"
                            : "text-muted-foreground"
                      }
                    >
                      {it.variance_quantity > 0 ? `+${it.variance_quantity}` : it.variance_quantity}
                    </span>
                  </td>
                  <td data-label={t("Admin.Receipts.unitCost")} className="px-4 py-3 text-muted-foreground font-mono">
                    {isOpeningDraft ? (
                      <OpeningCostCell
                        item={it}
                        title={titleOf(it)}
                        costInputs={costInputs}
                        setCostInputs={setCostInputs}
                        freeInputs={freeInputs}
                        setFreeInputs={setFreeInputs}
                        onEdited={() => setCostSavedMsg(null)}
                      />
                    ) : it.is_unvalued ? (
                      <span className="text-warning text-xs">{t("Admin.Stocktakes.unvalued")}</span>
                    ) : (
                      `${it.unit_cost.toFixed(2)} AZN`
                    )}
                  </td>
                  <td data-label={t("Admin.Stocktakes.colValue")} className="px-4 py-3 text-right font-mono font-bold">
                    <span
                      className={
                        it.variance_value < 0
                          ? "text-destructive"
                          : it.variance_value > 0
                            ? "text-success"
                            : "text-muted-foreground"
                      }
                    >
                      {it.variance_value > 0
                        ? `+${it.variance_value.toFixed(2)}`
                        : it.variance_value.toFixed(2)}{" "}
                      AZN
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </form>
  );
}
