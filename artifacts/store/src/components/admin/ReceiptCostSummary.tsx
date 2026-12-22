import { useI18n } from "@/lib/i18n/context";
import { receiptTotals } from "@/lib/receipt-review";
import type { ReceiptLineItem } from "./ReceiptLinesTable";

interface ReceiptCostSummaryProps {
  lines: ReceiptLineItem[];
  additionalCosts?: number | null;
}

export function ReceiptCostSummary({ lines, additionalCosts }: ReceiptCostSummaryProps) {
  const { t } = useI18n();
  const { goods, extra, total } = receiptTotals(lines, additionalCosts);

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
          <span className="tabular text-foreground">{goods.toFixed(2)} AZN</span>
        </div>

        {extra > 0 && (
          <div className="flex justify-between pt-1.5 border-t border-border text-muted-foreground">
            <span>{t("Admin.Receipts.additionalCosts")}</span>
            <span className="tabular text-foreground">{extra.toFixed(2)} AZN</span>
          </div>
        )}

        <div className="flex justify-between font-bold text-base pt-2 border-t border-border">
          <span>{t("Admin.Receipts.totalCost")}</span>
          <span className="tabular text-ink">{total.toFixed(2)} AZN</span>
        </div>
      </div>
    </div>
  );
}
