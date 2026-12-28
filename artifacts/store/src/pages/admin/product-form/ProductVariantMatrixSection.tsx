import { Plus, X } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { useI18n } from "@/lib/i18n/context";
import { createMatrixOption, MAX_MATRIX_OPTIONS, MAX_MATRIX_VARIANTS, type MatrixOptionDraft, type MatrixRowDraft } from "./variant-matrix";
import { VariantMatrixRows } from "./VariantMatrixRows";

interface Props {
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  options: MatrixOptionDraft[];
  onOptionsChange: (next: MatrixOptionDraft[]) => void;
  rows: MatrixRowDraft[];
  onRowsChange: (next: MatrixRowDraft[]) => void;
  truncated: boolean;
  defaultPrice: string;
  defaultCost: string;
  defaultCostIsFree: boolean;
  error?: string;
}

export function ProductVariantMatrixSection({
  enabled, onToggle, options, onOptionsChange, rows, onRowsChange,
  truncated, defaultPrice, defaultCost, defaultCostIsFree, error,
}: Props) {
  const { t } = useI18n();
  const patchOption = (id: string, patch: Partial<MatrixOptionDraft>) =>
    onOptionsChange(options.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  const applyDefaultsToAll = () =>
    onRowsChange(rows.map((r) => ({
      ...r,
      ...(defaultPrice.trim() ? { price: defaultPrice.trim() } : {}),
      ...(defaultCost.trim() ? { cost: defaultCost.trim(), costIsFree: defaultCostIsFree } : {}),
    })));

  return (
    <Panel title={t("Admin.Variants.matrixTitle")} description={t("Admin.Variants.matrixHint")}>
      <div className="space-y-4">
        <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
          <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} className="size-4 accent-foreground" />
          {t("Admin.Variants.matrixToggle")}
        </label>

        {enabled && (
          <div className="space-y-4">
            {error && <p id="variant-matrix-error" tabIndex={-1} role="alert" className="text-xs text-destructive outline-none">{error}</p>}

            <div className="space-y-2">
              {options.map((opt, idx) => (
                <div key={opt.id} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    value={opt.name}
                    onChange={(e) => patchOption(opt.id, { name: e.target.value })}
                    placeholder={t("Admin.Variants.optionNamePlaceholder")}
                    aria-label={`${t("Admin.Variants.matrixOptionName")} ${idx + 1}`}
                    className="sm:w-36 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  />
                  <input
                    value={opt.rawValues}
                    onChange={(e) => patchOption(opt.id, { rawValues: e.target.value })}
                    placeholder={t("Admin.Variants.optionValuesPlaceholder")}
                    aria-label={`${t("Admin.Variants.matrixOptionValues")} ${idx + 1}`}
                    className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  />
                  {options.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onOptionsChange(options.filter((o) => o.id !== opt.id))}
                      aria-label={t("Admin.Variants.removeOptionAria").replace("{name}", opt.name || `#${idx + 1}`)}
                      className="self-end sm:self-center rounded-lg border border-border p-2 text-muted-foreground hover:text-destructive"
                    >
                      <X size={14} aria-hidden />
                    </button>
                  )}
                </div>
              ))}
              {options.length < MAX_MATRIX_OPTIONS && (
                <button
                  type="button"
                  onClick={() => onOptionsChange([...options, createMatrixOption()])}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                >
                  <Plus size={13} aria-hidden /> {t("Admin.Variants.addOption")}
                </button>
              )}
            </div>

            {truncated && (
              <p className="text-xs text-warning">
                {t("Admin.Variants.matrixLimitHint").replace("{max}", String(MAX_MATRIX_VARIANTS))}
              </p>
            )}

            {rows.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">
                    {t("Admin.Variants.matrixCount").replace("{count}", String(rows.length))}
                  </span>
                  <button type="button" onClick={applyDefaultsToAll} className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted">
                    {t("Admin.Variants.matrixApplyAll")}
                  </button>
                </div>

                <VariantMatrixRows rows={rows} onRowsChange={onRowsChange} />
              </div>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
