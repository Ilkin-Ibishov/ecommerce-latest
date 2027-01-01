import { useState } from "react";
import type React from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { receiptErrorKey } from "@/lib/receipt-error";
import { unitLabel } from "@/lib/unit-label";
import { ReceiptCostCell } from "./ReceiptCostCell";

export interface ReceiptLineItem {
  id: string;
  receipt_id?: string;
  variant_id: string;
  sku: string | null;
  unit_of_measure?: string | null;
  product_title: string | null;
  /** Option values such as colour and size; absent from an older API. */
  options?: string[];
  quantity: number;
  sort_order?: number;
  unit_cost?: number | null;
  total_cost?: number | null;
  /** The fields below are absent from an older API; the page then shows no hint. */
  sale_price?: number | null;
  /** Draft, money.view: the invoice cost of the newest confirmed receipt of this item. */
  last_unit_cost?: number | null;
  last_cost_at?: string | null;
  /** Confirmed, money.view: unit cost with its share of the extra costs. */
  landed_unit_cost?: number | null;
  created_at?: string;
}

interface ReceiptLinesTableProps {
  lines: ReceiptLineItem[];
  isDraft: boolean;
  /** #541: cost columns need money.view (receipt routes strip cost without it). */
  seesCost: boolean;
  /** Final unit costs differ from the invoice only when the receipt has extra costs. */
  showLanded?: boolean;
  /** Without money.view: costs typed in this visit, by line, for the warning only. */
  typedCosts?: Record<string, number>;
  onDeleteLine: (lineId: string) => Promise<void>;
  onUpdateLine?: (
    lineId: string,
    updates: { quantity?: number; unit_cost?: number },
  ) => Promise<void>;
}

export function ReceiptLinesTable({
  lines,
  isDraft,
  seesCost,
  showLanded = false,
  typedCosts,
  onDeleteLine,
  onUpdateLine,
}: ReceiptLinesTableProps) {
  const { t } = useI18n();
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [costDrafts, setCostDrafts] = useState<Record<string, string>>({});
  // Lines whose cost a seller saved in this visit; the server never tells a seller which lines have one.
  const [savedCostIds, setSavedCostIds] = useState<Set<string>>(() => new Set());
  const [savingCells, setSavingCells] = useState<Set<string>>(() => new Set());
  const [rowError, setRowError] = useState<string | null>(null);
  const setCellSaving = (key: string, on: boolean) =>
    setSavingCells((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  // Drafts hold only what the user is typing; untouched rows show server values.
  const qtyValue = (line: ReceiptLineItem) => qtyDrafts[line.id] ?? String(line.quantity);
  const costValue = (line: ReceiptLineItem) =>
    costDrafts[line.id] ?? (line.unit_cost != null ? String(line.unit_cost) : "");
  const clearDraft = (
    set: React.Dispatch<React.SetStateAction<Record<string, string>>>,
    id: string,
  ) =>
    set((prev) => {
      if (!(id in prev)) return prev;
      const { [id]: _removed, ...rest } = prev;
      return rest;
    });

  const commitQuantity = async (line: ReceiptLineItem) => {
    if (!onUpdateLine) return;
    const raw = qtyValue(line);
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      setRowError(t("Admin.Receipts.qtyPositive"));
      clearDraft(setQtyDrafts, line.id);
      return;
    }
    if (parsed === Number(line.quantity)) {
      clearDraft(setQtyDrafts, line.id);
      return;
    }

    const cellKey = `${line.id}:qty`;
    setCellSaving(cellKey, true);
    setRowError(null);
    try {
      await onUpdateLine(line.id, { quantity: parsed });
      clearDraft(setQtyDrafts, line.id);
    } catch (err: unknown) {
      setRowError(t(receiptErrorKey(err)));
      clearDraft(setQtyDrafts, line.id);
    } finally {
      setCellSaving(cellKey, false);
    }
  };

  const saveUnitCost = async (line: ReceiptLineItem, parsed: number) => {
    if (!onUpdateLine) return;
    if (!Number.isFinite(parsed) || parsed < 0) {
      setRowError(t("Admin.Receipts.costNonNegative"));
      clearDraft(setCostDrafts, line.id);
      return;
    }
    if (line.unit_cost != null && parsed === Number(line.unit_cost)) {
      clearDraft(setCostDrafts, line.id);
      return;
    }

    const cellKey = `${line.id}:cost`;
    setCellSaving(cellKey, true);
    setRowError(null);
    try {
      await onUpdateLine(line.id, { unit_cost: parsed });
      clearDraft(setCostDrafts, line.id);
      setSavedCostIds((prev) => new Set(prev).add(line.id));
    } catch (err: unknown) {
      setRowError(t(receiptErrorKey(err)));
      clearDraft(setCostDrafts, line.id);
    } finally {
      setCellSaving(cellKey, false);
    }
  };

  const commitUnitCost = async (line: ReceiptLineItem) => {
    const raw = costValue(line).trim();
    if (raw === "") return;
    await saveUnitCost(line, Number(raw));
  };

  const costCell = (line: ReceiptLineItem, title: string, missingCost: boolean, disabled: boolean) => (
    <ReceiptCostCell
      line={line}
      title={title}
      seesCost={seesCost}
      draft={costDrafts[line.id]}
      saved={savedCostIds.has(line.id)}
      typedCost={typedCosts?.[line.id]}
      missingCost={missingCost}
      disabled={disabled}
      onChange={(value) => {
        setCostDrafts((prev) => ({ ...prev, [line.id]: value }));
        if (rowError) setRowError(null);
      }}
      onCommit={() => void commitUnitCost(line)}
      onApplyLastCost={
        missingCost && line.last_unit_cost != null
          ? (value) => void saveUnitCost(line, value)
          : undefined
      }
    />
  );

  if (lines.length === 0) {
    return (
      <div className="text-center py-12 border border-dashed border-border rounded-xl text-sm text-muted-foreground">
        {t("Admin.Receipts.noLines")}
      </div>
    );
  }

  return (
    <div className="border border-border rounded-xl overflow-hidden bg-card">
      {rowError && (
        <div
          role="alert"
          aria-live="polite"
          className="px-4 py-2 text-xs text-destructive bg-destructive/10 border-b border-destructive/20"
        >
          {rowError}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="admin-cards w-full text-left text-sm">
          <thead className="bg-muted/40 border-b border-border text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3">{t("Admin.Receipts.item")}</th>
              <th className="px-4 py-3">{t("Admin.Receipts.variant")}</th>
              <th className="px-4 py-3 text-right">{t("Admin.Receipts.quantity")}</th>
              {!seesCost && isDraft && (
                <th className="px-4 py-3 text-right">{t("Admin.Receipts.invoiceCost")}</th>
              )}
              {seesCost && (
                <>
                  <th className="px-4 py-3 text-right">{t("Admin.Receipts.unitCost")}</th>
                  <th className="px-4 py-3 text-right">{t("Admin.Receipts.totalCost")}</th>
                  {showLanded && <th className="px-4 py-3 text-right">{t("Admin.Receipts.landedCost")}</th>}
                </>
              )}
              {isDraft && <th className="px-4 py-3 text-right"></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {lines.map((line) => {
              const title = line.product_title || line.sku || line.variant_id.slice(0, 8);
              const sku = line.sku ?? line.variant_id.slice(0, 8);
              const uom = unitLabel(t, line.unit_of_measure);
              const missingCost = isDraft && seesCost && line.unit_cost == null;
              const qtySaving = savingCells.has(`${line.id}:qty`);
              const costSaving = savingCells.has(`${line.id}:cost`);
              const hasLastCost = line.last_unit_cost != null;

              return (
                <tr
                  key={line.id}
                  className={`transition ${
                    missingCost ? "bg-amber-500/5 hover:bg-amber-500/10" : "hover:bg-muted/30"
                  }`}
                >
                  <td data-label="" className="px-4 py-3 font-medium text-foreground">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{title}</span>
                      {missingCost && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                          <AlertTriangle size={11} aria-hidden="true" />
                          {t(hasLastCost ? "Admin.Receipts.missingCostThisReceipt" : "Admin.Receipts.missingCost")}
                        </span>
                      )}
                    </div>
                    {!!line.options?.length && <p className="text-xs font-normal text-muted-foreground break-words">{line.options.join(" · ")}</p>}
                  </td>
                  <td data-label={t("Admin.Receipts.variant")} className="px-4 py-3 text-muted-foreground text-xs font-mono">{sku}</td>
                  <td data-label={t("Admin.Receipts.quantity")} className="px-4 py-3 text-right font-medium">
                    {isDraft && onUpdateLine ? (
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <input
                          type="number"
                          inputMode="numeric"
                          min="1"
                          step="1"
                          disabled={qtySaving}
                          aria-label={`${t("Admin.Receipts.quantity")} ${title}`}
                          value={qtyDrafts[line.id] ?? String(line.quantity)}
                          onChange={(e) => {
                            setQtyDrafts((prev) => ({ ...prev, [line.id]: e.target.value }));
                            if (rowError) setRowError(null);
                          }}
                          onBlur={() => void commitQuantity(line)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                              e.preventDefault();
                              void commitQuantity(line);
                            }
                          }}
                          className="w-20 px-2 py-1 text-right text-xs font-mono max-md:min-h-10 max-md:text-base bg-background border border-border rounded focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                        />
                        <span className="text-xs text-muted-foreground font-normal">{uom}</span>
                      </div>
                    ) : (
                      <span>
                        {line.quantity}{" "}
                        <span className="text-xs text-muted-foreground font-normal">{uom}</span>
                      </span>
                    )}
                  </td>
                  {!seesCost && isDraft && (
                    <td data-label={t("Admin.Receipts.invoiceCost")} className="px-4 py-3 text-right font-mono text-xs">
                      {onUpdateLine && costCell(line, title, missingCost, costSaving)}
                    </td>
                  )}
                  {seesCost && (
                    <>
                      <td data-label={t("Admin.Receipts.unitCost")} className="px-4 py-3 text-right font-mono text-xs">
                        {isDraft && onUpdateLine ? costCell(line, title, missingCost, costSaving) : formatAzn(line.unit_cost)}
                      </td>
                      <td data-label={t("Admin.Receipts.totalCost")} className="px-4 py-3 text-right tabular font-medium text-xs">
                        {formatAzn(line.total_cost)}
                      </td>
                      {showLanded && (
                        <td data-label={t("Admin.Receipts.landedCost")} className="px-4 py-3 text-right tabular font-medium text-xs">
                          {formatAzn(line.landed_unit_cost)}
                        </td>
                      )}
                    </>
                  )}
                  {isDraft && (
                    <td data-label="" className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void onDeleteLine(line.id)}
                        disabled={qtySaving || costSaving}
                        className="inline-flex items-center justify-center p-1 max-md:min-w-10 rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition disabled:opacity-50"
                        title={t("Admin.Common.delete")}
                        aria-label={`${t("Admin.Common.delete")} ${title}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!seesCost && (
        <div className="p-3 bg-muted/20 border-t border-border text-center text-xs text-muted-foreground">
          {t("Admin.Receipts.costHiddenStaff")}
        </div>
      )}
    </div>
  );
}
