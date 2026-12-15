import { type Dispatch, type SetStateAction } from "react";
import { useI18n } from "@/lib/i18n/context";
import { missingOpeningCost, takesOpeningCost, type CostInputs, type FreeInputs } from "./opening-costs";
import type { VarianceItemResponse } from "./types";

interface Props {
  item: VarianceItemResponse;
  title: string;
  costInputs: CostInputs;
  setCostInputs: Dispatch<SetStateAction<CostInputs>>;
  freeInputs: FreeInputs;
  setFreeInputs: Dispatch<SetStateAction<FreeInputs>>;
  onEdited: () => void;
}

/**
 * The opening count's cost cell (audit findings 1 and 4): an item with a cost of its own shows that cost and takes
 * none here; any other item takes a price, and 0 counts only with the "pulsuz" tick.
 */
export function OpeningCostCell({ item, title, costInputs, setCostInputs, freeInputs, setFreeInputs, onEdited }: Props) {
  const { t } = useI18n();

  if (!takesOpeningCost(item)) {
    return (
      <div className="flex flex-col items-start gap-0.5">
        <span>{`${item.unit_cost.toFixed(2)} AZN`}</span>
        <span className="text-[11px] font-sans text-muted-foreground">{t("Admin.Stocktakes.keepsOwnCost")}</span>
      </div>
    );
  }

  const missing = missingOpeningCost(item);
  return (
    <div className="flex flex-col items-start gap-1">
      <div className="inline-flex items-center gap-1.5">
        <input
          type="number"
          name={`opening_cost_${item.variant_id}`}
          inputMode="decimal"
          min="0"
          step="0.01"
          placeholder="0.00"
          aria-label={`${t("Admin.Receipts.unitCost")} ${title}`}
          aria-invalid={missing || undefined}
          value={costInputs[item.variant_id] ?? ""}
          onChange={(e) => {
            const value = e.target.value;
            setCostInputs((prev) => ({ ...prev, [item.variant_id]: value }));
            onEdited();
          }}
          className={`w-24 px-2 py-1 text-right text-xs font-mono bg-background border rounded focus:outline-none focus:ring-1 focus:ring-primary ${
            missing ? "border-warning/30" : "border-border"
          }`}
        />
        <span className="text-xs">AZN</span>
      </div>
      <label className="inline-flex items-center gap-1.5 text-[11px] font-sans text-muted-foreground cursor-pointer select-none">
        <input
          type="checkbox"
          name={`opening_cost_free_${item.variant_id}`}
          aria-label={`${t("Admin.Variants.costFree")} ${title}`}
          checked={freeInputs[item.variant_id] ?? false}
          onChange={(e) => {
            const checked = e.target.checked;
            setFreeInputs((prev) => ({ ...prev, [item.variant_id]: checked }));
            onEdited();
          }}
          className="rounded accent-primary"
        />
        {t("Admin.Variants.costFree")}
      </label>
    </div>
  );
}
