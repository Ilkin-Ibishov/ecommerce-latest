import type { ReceiptLineItem } from "@/components/admin/ReceiptLinesTable";
import { formatAzn } from "@/lib/format-money";
import { receiptTotals } from "@/lib/receipt-review";
import { unitLabel } from "@/lib/unit-label";

type T = (key: string) => string;

/** "2 sətir, 3 ədəd"; the unit is named only when all lines share it. */
export function goodsText(t: T, lines: ReceiptLineItem[]): string {
  const { lines: count, quantity, unit } = receiptTotals(lines);
  return t(unit === null ? "Admin.Receipts.confirmCountMixed" : "Admin.Receipts.confirmCount")
    .replace("{lines}", String(count))
    .replace("{quantity}", String(quantity))
    .replace("{unit}", () => unitLabel(t, unit));
}

/** Which line goes: two lines of one product differ only by quantity and cost. The cost is there only for money.view. */
export function deleteQuestion(t: T, line: ReceiptLineItem): string {
  const details = [`${line.quantity} ${unitLabel(t, line.unit_of_measure)}`];
  if (line.unit_cost != null) details.push(formatAzn(line.unit_cost));
  return t("Admin.Receipts.deleteLine")
    .replace("{details}", () => details.join(", "))
    .replace("{name}", () => line.product_title || line.sku || "—");
}
