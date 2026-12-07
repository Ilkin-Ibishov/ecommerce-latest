import { type Dispatch, type SetStateAction } from "react";
import { Save } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatLocalTime, type VarianceItemResponse } from "./types";

interface Props {
  items: VarianceItemResponse[];
  isOpeningDraft: boolean;
  savingCosts: boolean;
  costInputs: Record<string, string>;
  setCostInputs: Dispatch<SetStateAction<Record<string, string>>>;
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
  );
}
