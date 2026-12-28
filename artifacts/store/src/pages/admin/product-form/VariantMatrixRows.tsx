import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { MatrixRowDraft } from "./variant-matrix";

interface Props {
  rows: MatrixRowDraft[];
  onRowsChange: (next: MatrixRowDraft[]) => void;
}

const INPUT = "h-9 w-full min-w-0 rounded-lg border border-border bg-background px-2.5 text-sm tabular-nums disabled:opacity-50";
const FIELD = "flex min-w-0 flex-col gap-1 text-[11px] font-medium text-muted-foreground";

// One card per variant row. Cards at every width: no table, so no horizontal scroll and
// each input renders exactly once (aria-labels and test ids stay unique).
export function VariantMatrixRows({ rows, onRowsChange }: Props) {
  const { t } = useI18n();
  const patchRow = (idx: number, patch: Partial<MatrixRowDraft>) =>
    onRowsChange(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-2">
      {rows.map((row, idx) => {
        const label = row.optionValues.join(" / ");
        const tracked = row.trackStock !== false;
        return (
          <div key={row.key} className="space-y-2 rounded-xl border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 text-sm font-medium">
                <span className="break-words">{label}</span>
                {idx === 0 && (
                  <span className="ml-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand">
                    {t("Admin.Variants.default")}
                  </span>
                )}
              </div>
              {rows.length > 1 && (
                <button
                  type="button"
                  onClick={() => onRowsChange(rows.filter((_, i) => i !== idx))}
                  aria-label={t("Admin.Variants.matrixRemoveRowAria").replace("{name}", label)}
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive"
                >
                  <X size={14} aria-hidden />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className={FIELD}>
                {t("Admin.Variants.sku")}
                <input value={row.sku} onChange={(e) => patchRow(idx, { sku: e.target.value })} aria-label={`${label}: ${t("Admin.Variants.sku")}`} className={`${INPUT} font-mono`} />
              </label>
              <label className={FIELD}>
                {t("Admin.Variants.barcode")}
                <input value={row.barcode} onChange={(e) => patchRow(idx, { barcode: e.target.value })} aria-label={`${label}: ${t("Admin.Variants.barcode")}`} className={`${INPUT} font-mono`} />
              </label>
              <label className={FIELD}>
                {t("Admin.Variants.priceAzn")}
                <input type="number" min={tracked ? 0.01 : 0} step="0.01" value={row.price} onChange={(e) => patchRow(idx, { price: e.target.value })} aria-label={`${label}: ${t("Admin.Variants.priceAzn")}`} className={INPUT} />
              </label>
              <div className={FIELD}>
                <label className="flex flex-col gap-1">
                  {t("Admin.Variants.cost")}
                  <input type="number" min={0} step="0.01" value={row.cost} onChange={(e) => patchRow(idx, { cost: e.target.value })} aria-label={`${label}: ${t("Admin.Variants.cost")}`} className={INPUT} />
                </label>
                {row.cost.trim() !== "" && Number(row.cost) === 0 && (
                  <label className="flex min-h-9 items-center gap-1.5 text-[11px] text-muted-foreground">
                    <input type="checkbox" checked={row.costIsFree} onChange={(e) => patchRow(idx, { costIsFree: e.target.checked })} />
                    {t("Admin.Variants.costFree")}
                  </label>
                )}
              </div>
              <label className={FIELD}>
                {t("Admin.Variants.initialStock")}
                <input type="number" min={0} step="1" value={tracked ? row.stock : "0"} disabled={!tracked} onChange={(e) => patchRow(idx, { stock: e.target.value })} aria-label={`${label}: ${t("Admin.Variants.initialStock")}`} className={INPUT} />
              </label>
              <label className={FIELD}>
                {t("Admin.Variants.trackStock")}
                <span className="flex h-9 items-center">
                  <input type="checkbox" checked={tracked} onChange={(e) => patchRow(idx, { trackStock: e.target.checked, ...(e.target.checked ? {} : { stock: "0" }) })} aria-label={`${label}: ${t("Admin.Variants.trackStock")}`} className="size-4" />
                </span>
              </label>
            </div>
          </div>
        );
      })}
    </div>
  );
}
