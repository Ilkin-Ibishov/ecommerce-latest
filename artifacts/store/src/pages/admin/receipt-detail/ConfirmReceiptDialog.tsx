import { AlertTriangle } from "lucide-react";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import type { ReceiptLineItem } from "@/components/admin/ReceiptLinesTable";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { isAboveSalePrice, receiptTotals, type Unfinished } from "@/lib/receipt-review";
import { goodsText } from "./goods-text";
import type { ReceiptDetailResponse } from "./types";

interface Props {
  receipt: ReceiptDetailResponse;
  lines: ReceiptLineItem[];
  /** money.view: without it the question names no amount. */
  seesCost: boolean;
  /** Without money.view: costs this person typed in this visit, by line. */
  typedCosts: Record<string, number>;
  unfinished: Unfinished;
  /** A line entered while the question was opening is still on its way. */
  waiting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Says what is about to be confirmed: a confirmed receipt is never edited. Its warnings never block. */
export function ConfirmReceiptDialog({ receipt, lines, seesCost, typedCosts, unfinished, waiting, onConfirm, onCancel }: Props) {
  const { t } = useI18n();
  const { extra, total } = receiptTotals(lines, receipt.additional_costs);
  const above = lines.filter((l) => isAboveSalePrice(seesCost ? l.unit_cost : typedCosts[l.id], l.sale_price)).length;

  const facts: Array<[string, string]> = [
    [t("Admin.Receipts.supplier"), receipt.supplier_name ?? t("Admin.Receipts.noSupplier")],
    [t("Admin.Receipts.confirmGoods"), goodsText(t, lines)],
  ];
  if (seesCost) {
    const including = extra > 0 ? ` (${t("Admin.Receipts.confirmExtra").replace("{amount}", formatAzn(extra))})` : "";
    facts.push([t("Admin.Receipts.confirmAmount"), `${formatAzn(total)}${including}`]);
  }
  const warnings = [
    above > 0 && t("Admin.Receipts.warnAboveSale").replace("{count}", String(above)),
    unfinished.text !== "" && t("Admin.Receipts.warnTextLeft").replace("{text}", () => unfinished.text),
    unfinished.failed > 0 && t("Admin.Receipts.warnNotAdded").replace("{count}", String(unfinished.failed)),
  ].filter((w) => w !== false);

  return (
    <ConfirmDialog
      open
      title={t("Admin.Receipts.post")}
      message={t("Admin.Receipts.confirmEffect")}
      confirmLabel={t("Admin.Common.confirm")}
      cancelLabel={t("Admin.Common.cancel")}
      confirmDisabled={waiting}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {facts.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="min-w-0 break-words text-right font-medium text-foreground tabular">{value}</dd>
          </div>
        ))}
      </dl>
      {warnings.length > 0 && (
        <ul className="space-y-1.5 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning-text">
          {warnings.map((warning) => (
            <li key={warning} className="flex items-start gap-2">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{warning}</span>
            </li>
          ))}
        </ul>
      )}
    </ConfirmDialog>
  );
}
