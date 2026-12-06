import { useI18n } from "@/lib/i18n/context";
import type { ReceiptLineItem } from "./ReceiptLinesTable";

interface ReceiptCostSummaryProps {
  lines: ReceiptLineItem[];
  additionalCosts?: number | null;
}

export function ReceiptCostSummary({ lines, additionalCosts }: ReceiptCostSummaryProps) {
  const { t } = useI18n();

  const itemsSubtotal = lines.reduce((sum, l) => {
    if (l.total_cost != null && Number.isFinite(Number(l.total_cost))) {
      return sum + Number(l.total_cost);
    }
    if (l.unit_cost != null && Number.isFinite(Number(l.unit_cost))) {
      return sum + Number(l.quantity) * Number(l.unit_cost);
    }
    return sum;
  }, 0);

  const extraCostsTotal =
    typeof additionalCosts === "number" && Number.isFinite(additionalCosts) && additionalCosts > 0
      ? additionalCosts
      : 0;
  const grandTotal = itemsSubtotal + extraCostsTotal;

  return (
    <div className="bg-card border border-border rounded-xl p-4 space-y-3 max-w-sm ml-auto">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {t("Admin.Receipts.totalCost")}
      </h4>

      <div className="space-y-1.5 text-sm">
        <div className="flex justify-between text-muted-foreground">
          <span>
            {t("Admin.Receipts.item")} ({lines.length})
          </span>
          <span className="font-mono text-foreground">{itemsSubtotal.toFixed(2)} ₼</span>
        </div>

        {extraCostsTotal > 0 && (
          <div className="flex justify-between pt-1.5 border-t border-border text-muted-foreground">
            <span>{t("Admin.Receipts.additionalCosts")}</span>
            <span className="font-mono text-foreground">{extraCostsTotal.toFixed(2)} ₼</span>
          </div>
        )}

        <div className="flex justify-between font-bold text-base pt-2 border-t border-border">
          <span>{t("Admin.Receipts.totalCost")}</span>
          <span className="font-mono text-primary">{grandTotal.toFixed(2)} ₼</span>
        </div>
      </div>
    </div>
  );
}
