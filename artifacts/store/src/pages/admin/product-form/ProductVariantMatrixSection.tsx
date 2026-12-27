import { Plus, X } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { useI18n } from "@/lib/i18n/context";
import { MAX_MATRIX_OPTIONS, MAX_MATRIX_VARIANTS, type MatrixOptionDraft, type MatrixRowDraft } from "./variant-matrix";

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
  const patchOption = (idx: number, patch: Partial<MatrixOptionDraft>) =>
    onOptionsChange(options.map((o, i) => (i === idx ? { ...o, ...patch } : o)));
  const patchRow = (idx: number, patch: Partial<MatrixRowDraft>) =>
    onRowsChange(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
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
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

            <div className="space-y-2">
              {options.map((opt, idx) => (
                <div key={idx} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    value={opt.name}
                    onChange={(e) => patchOption(idx, { name: e.target.value })}
                    placeholder={t("Admin.Variants.optionNamePlaceholder")}
                    aria-label={`${t("Admin.Variants.matrixOptionName")} ${idx + 1}`}
                    className="sm:w-36 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  />
                  <input
                    value={opt.rawValues}
                    onChange={(e) => patchOption(idx, { rawValues: e.target.value })}
                    placeholder={t("Admin.Variants.optionValuesPlaceholder")}
                    aria-label={`${t("Admin.Variants.matrixOptionValues")} ${idx + 1}`}
                    className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  />
                  {options.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onOptionsChange(options.filter((_, i) => i !== idx))}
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
                  onClick={() => onOptionsChange([...options, { name: "", rawValues: "" }])}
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

                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full min-w-[640px] text-xs">
                    <thead className="bg-muted/50 text-left text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">{t("Admin.Variants.variant")}</th>
                        <th className="px-2 py-2 font-medium">{t("Admin.Variants.sku")}</th>
                        <th className="px-2 py-2 font-medium">{t("Admin.Variants.barcode")}</th>
                        <th className="px-2 py-2 font-medium">{t("Admin.Variants.priceAzn")}</th>
                        <th className="px-2 py-2 font-medium">{t("Admin.Variants.cost")}</th>
                        <th className="px-2 py-2 font-medium">{t("Admin.Variants.initialStock")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {rows.map((row, idx) => (
                        <tr key={row.key}>
                          <td className="px-3 py-2 font-medium whitespace-nowrap">
                            {row.optionValues.join(" / ")}
                            {idx === 0 && (
                              <span className="ml-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand">
                                {t("Admin.Variants.default")}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <input value={row.sku} onChange={(e) => patchRow(idx, { sku: e.target.value })} className="w-28 rounded border border-border bg-background px-2 py-1 font-mono" />
                          </td>
                          <td className="px-2 py-2">
                            <input value={row.barcode} onChange={(e) => patchRow(idx, { barcode: e.target.value })} className="w-32 rounded border border-border bg-background px-2 py-1 font-mono" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" min={0.01} step="0.01" value={row.price} onChange={(e) => patchRow(idx, { price: e.target.value })} className="w-24 rounded border border-border bg-background px-2 py-1 tabular-nums" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" min={0} step="0.01" value={row.cost} onChange={(e) => patchRow(idx, { cost: e.target.value })} className="w-24 rounded border border-border bg-background px-2 py-1 tabular-nums" />
                            {row.cost.trim() !== "" && Number(row.cost) === 0 && (
                              <label className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                                <input type="checkbox" checked={row.costIsFree} onChange={(e) => patchRow(idx, { costIsFree: e.target.checked })} />
                                {t("Admin.Variants.costFree")}
                              </label>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" min={0} step="1" value={row.stock} onChange={(e) => patchRow(idx, { stock: e.target.value })} className="w-20 rounded border border-border bg-background px-2 py-1 tabular-nums" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
