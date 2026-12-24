import { useId } from "react";
import { AlertTriangle } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatDate } from "@/lib/format-date";
import { formatAzn, toAmount } from "@/lib/format-money";
import { isAboveSalePrice } from "@/lib/receipt-review";
import type { ReceiptLineItem } from "./ReceiptLinesTable";

interface ReceiptCostCellProps {
  line: ReceiptLineItem;
  title: string;
  /** money.view. Without it the field is write-only: a seller never reads a cost back, not even whether one is saved (S2). */
  seesCost: boolean;
  /** What is being typed now; undefined when the field is untouched. */
  draft: string | undefined;
  /** Without money.view: a cost was saved here in this visit. */
  saved: boolean;
  /** Without money.view: the cost this person typed in this visit. Only for the warning, never shown. */
  typedCost: number | undefined;
  missingCost: boolean;
  disabled: boolean;
  onChange: (value: string) => void;
  onCommit: () => void;
}

/** The cost field of a draft line, with what helps to see a wrong number: the last purchase and the sale price. */
export function ReceiptCostCell({
  line, title, seesCost, draft, saved, typedCost, missingCost, disabled, onChange, onCommit,
}: ReceiptCostCellProps) {
  const { t } = useI18n();
  const hintsId = useId();
  const stored = seesCost ? line.unit_cost : typedCost;
  const above = isAboveSalePrice(draft === undefined ? stored : toAmount(draft), line.sale_price);
  const last = seesCost ? line.last_unit_cost : null;

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <div className="inline-flex items-center justify-end gap-1">
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          disabled={disabled}
          placeholder={saved && !seesCost ? `✓ ${t("Admin.Receipts.costEntered")}` : "0.00"}
          aria-label={`${t(seesCost ? "Admin.Receipts.unitCost" : "Admin.Receipts.invoiceCost")} ${title}`}
          aria-invalid={missingCost || undefined}
          aria-describedby={above || last != null ? hintsId : undefined}
          value={draft ?? (seesCost && line.unit_cost != null ? String(line.unit_cost) : "")}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onCommit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onCommit();
            }
          }}
          className={`${seesCost ? "w-24" : "w-32"} px-2 py-1 text-right text-xs font-mono max-md:min-h-10 max-md:text-base bg-background border rounded focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 ${
            missingCost ? "border-amber-500" : "border-border"
          }`}
        />
        <span className="text-muted-foreground">AZN</span>
      </div>
      {(above || last != null) && (
        <div id={hintsId} className="space-y-0.5 text-right font-sans text-xs">
          {last != null && (
            <p className="text-muted-foreground">
              {t("Admin.Receipts.lastPurchase").replace("{price}", formatAzn(last)).replace("{date}", formatDate(line.last_cost_at))}
            </p>
          )}
          {above && (
            <p className="flex items-start justify-end gap-1 text-warning">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{t("Admin.Receipts.aboveSalePrice").replace("{price}", formatAzn(line.sale_price))}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
