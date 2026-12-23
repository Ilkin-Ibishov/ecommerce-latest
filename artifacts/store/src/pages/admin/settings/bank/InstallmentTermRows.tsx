import { Trash2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import type { InstallmentTermDraft } from "./bank-channels-api";

const QUICK_TERMS = [3, 6, 12, 18] as const;

type RowErrors = Record<
  string,
  { term?: TranslationKey; pct?: TranslationKey; fixed?: TranslationKey; markup?: TranslationKey }
>;

interface Props {
  rows: InstallmentTermDraft[];
  errors: RowErrors;
  showErrors: boolean;
  onChangeRow: (key: string, patch: Partial<InstallmentTermDraft>) => void;
  onAddRow: (months?: number) => void;
  onRemoveRow: (key: string) => void;
}

export function InstallmentTermRows({ rows, errors, showErrors, onChangeRow, onAddRow, onRemoveRow }: Props) {
  const { t } = useI18n();
  const usedTerms = new Set(rows.map((r) => r.term_months.trim()));

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold text-ink">{t("Admin.Money.planTermsHeading")}</legend>

      <div className="flex flex-wrap gap-2">
        {QUICK_TERMS.map((m) => (
          <Button
            key={m}
            type="button"
            variant="outline"
            size="sm"
            disabled={usedTerms.has(String(m)) || rows.length >= 24}
            onClick={() => onAddRow(m)}
            className="min-h-11 px-3 md:min-h-9"
          >
            {t("Admin.Money.quickAddTerm").replace("{months}", String(m))}
          </Button>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={rows.length >= 24}
          onClick={() => onAddRow()}
          className="min-h-11 gap-1.5 px-3 md:min-h-9"
        >
          <Plus size={15} aria-hidden="true" />
          {t("Admin.Money.addTermRow")}
        </Button>
      </div>

      <div className="space-y-3">
        {rows.map((row) => {
          const err = showErrors ? errors[row.key] : undefined;
          return (
            <div key={row.key} className="space-y-3 rounded-xl border border-border bg-muted/40 p-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field label={t("Admin.Money.planTermMonthsLabel")} error={err?.term ? t(err.term) : undefined} required>
                  <Input
                    name={`term_${row.key}`}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={row.term_months}
                    onChange={(e) => onChangeRow(row.key, { term_months: e.target.value })}
                  />
                </Field>
                <Field label={t("Admin.Money.pctLabel")} error={err?.pct ? t(err.pct) : undefined}>
                  <Input
                    name={`pct_${row.key}`}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="7.5"
                    value={row.pct}
                    onChange={(e) => onChangeRow(row.key, { pct: e.target.value })}
                  />
                </Field>
                <Field label={t("Admin.Money.fixedFeeLabel")} error={err?.fixed ? t(err.fixed) : undefined}>
                  <Input
                    name={`fixed_${row.key}`}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={row.fixed_fee}
                    onChange={(e) => onChangeRow(row.key, { fixed_fee: e.target.value })}
                  />
                </Field>
                <Field label={t("Admin.Money.markupLabel")} error={err?.markup ? t(err.markup) : undefined}>
                  <Input
                    name={`markup_${row.key}`}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={row.markup_pct}
                    onChange={(e) => onChangeRow(row.key, { markup_pct: e.target.value })}
                  />
                </Field>
              </div>
              {rows.length > 1 && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onRemoveRow(row.key)}
                    aria-label={t("Admin.Money.removeTermRow")}
                    className="min-h-11 gap-1.5 text-muted-foreground hover:text-destructive md:min-h-9"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    {t("Admin.Money.removeTermRow")}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
