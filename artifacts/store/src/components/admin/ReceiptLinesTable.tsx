import { useState } from "react";
import type React from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { unitLabel } from "@/lib/unit-label";

export interface ReceiptLineItem {
  id: string;
  receipt_id?: string;
  variant_id: string;
  sku: string | null;
  unit_of_measure?: string | null;
  product_title: string | null;
  quantity: number;
  sort_order?: number;
  unit_cost?: number | null;
  total_cost?: number | null;
  created_at?: string;
}

interface ReceiptLinesTableProps {
  lines: ReceiptLineItem[];
  isDraft: boolean;
  /** #541: cost columns need money.view (receipt routes strip cost without it). */
  seesCost: boolean;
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
  onDeleteLine,
  onUpdateLine,
}: ReceiptLinesTableProps) {
  const { t } = useI18n();
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [costDrafts, setCostDrafts] = useState<Record<string, string>>({});
  // Lines whose cost a seller saved in this visit; the server never tells a seller which lines have one.
  const [savedCostIds, setSavedCostIds] = useState<Set<string>>(() => new Set());
  const [savingLineId, setSavingLineId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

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

    setSavingLineId(line.id);
    setRowError(null);
    try {
      await onUpdateLine(line.id, { quantity: parsed });
      clearDraft(setQtyDrafts, line.id);
    } catch (err: unknown) {
      setRowError(err instanceof Error ? err.message : t("Admin.Common.error"));
      clearDraft(setQtyDrafts, line.id);
    } finally {
      setSavingLineId(null);
    }
  };

  const commitUnitCost = async (line: ReceiptLineItem) => {
    if (!onUpdateLine) return;
    const raw = costValue(line).trim();
    if (raw === "") return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setRowError(t("Admin.Receipts.costNonNegative"));
      clearDraft(setCostDrafts, line.id);
      return;
    }
    if (line.unit_cost != null && parsed === Number(line.unit_cost)) {
      clearDraft(setCostDrafts, line.id);
      return;
    }

    setSavingLineId(line.id);
    setRowError(null);
    try {
      await onUpdateLine(line.id, { unit_cost: parsed });
      clearDraft(setCostDrafts, line.id);
      setSavedCostIds((prev) => new Set(prev).add(line.id));
    } catch (err: unknown) {
      setRowError(err instanceof Error ? err.message : t("Admin.Common.error"));
      clearDraft(setCostDrafts, line.id);
    } finally {
      setSavingLineId(null);
    }
  };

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
              const isSaving = savingLineId === line.id;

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
                          {t("Admin.Receipts.missingCost")}
                        </span>
                      )}
                    </div>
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
                          disabled={isSaving}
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
                      {onUpdateLine && (
                        <div className="inline-flex items-center justify-end gap-1">
                          {/* Write-only: a seller never reads a cost back, not even whether one is saved (S2). */}
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            disabled={isSaving}
                            placeholder={savedCostIds.has(line.id) ? `✓ ${t("Admin.Receipts.costEntered")}` : "0.00"}
                            aria-label={`${t("Admin.Receipts.invoiceCost")} ${title}`}
                            aria-invalid={missingCost || undefined}
                            value={costDrafts[line.id] ?? ""}
                            onChange={(e) => {
                              setCostDrafts((prev) => ({ ...prev, [line.id]: e.target.value }));
                              if (rowError) setRowError(null);
                            }}
                            onBlur={() => void commitUnitCost(line)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                void commitUnitCost(line);
                              }
                            }}
                            className={`w-32 px-2 py-1 text-right text-xs font-mono max-md:min-h-10 max-md:text-base bg-background border rounded focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 ${
                              missingCost ? "border-amber-500" : "border-border"
                            }`}
                          />
                          <span className="text-muted-foreground">AZN</span>
                        </div>
                      )}
                    </td>
                  )}
                  {seesCost && (
                    <>
                      <td data-label={t("Admin.Receipts.unitCost")} className="px-4 py-3 text-right font-mono text-xs">
                        {isDraft && onUpdateLine ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="0.01"
                              disabled={isSaving}
                              placeholder="0.00"
                              aria-label={`${t("Admin.Receipts.unitCost")} ${title}`}
                              aria-invalid={missingCost || undefined}
                              value={costValue(line)}
                              onChange={(e) => {
                                setCostDrafts((prev) => ({ ...prev, [line.id]: e.target.value }));
                                if (rowError) setRowError(null);
                              }}
                              onBlur={() => void commitUnitCost(line)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                  e.preventDefault();
                                  void commitUnitCost(line);
                                }
                              }}
                              className={`w-24 px-2 py-1 text-right text-xs font-mono max-md:min-h-10 max-md:text-base bg-background border rounded focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 ${
                                missingCost ? "border-amber-500" : "border-border"
                              }`}
                            />
                            <span className="text-muted-foreground">AZN</span>
                          </div>
                        ) : line.unit_cost != null ? (
                          `${Number(line.unit_cost).toFixed(2)} AZN`
                        ) : (
                          "—"
                        )}
                      </td>
                      <td data-label={t("Admin.Receipts.totalCost")} className="px-4 py-3 text-right tabular font-medium text-xs">
                        {line.total_cost != null ? `${Number(line.total_cost).toFixed(2)} AZN` : "—"}
                      </td>
                    </>
                  )}
                  {isDraft && (
                    <td data-label="" className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void onDeleteLine(line.id)}
                        disabled={isSaving}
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
