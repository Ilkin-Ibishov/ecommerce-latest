import { useI18n } from "@/lib/i18n/context";
import { Checkbox } from "@/components/ui/checkbox";
import { Notice } from "@/components/ui/notice";
import { stockItemName } from "@/lib/stock-items-error";
import type { UncountedState } from "./uncounted";

interface Props {
  state: UncountedState;
  disabled: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
}

/** A full count's "0 sayılacaq" list with the tick the owner must set before posting (rules §3, AC 20). */
export function UncountedList({ state, disabled, onConfirmedChange }: Props) {
  const { t } = useI18n();
  const count = state.items.length;

  return (
    <section aria-labelledby="uncounted-title" className="space-y-3 bg-card p-5 rounded-2xl border border-border">
      <h2 id="uncounted-title" className="text-sm font-bold text-foreground">
        {t("Admin.StocktakeScope.uncountedTitle").replace("{count}", String(count))}
      </h2>
      {state.loading && <p className="text-sm text-muted-foreground">{t("Admin.StocktakeScope.uncountedLoading")}</p>}
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      {!state.loading && !state.error && count === 0 && (
        <p className="text-sm text-muted-foreground">{t("Admin.StocktakeScope.uncountedEmpty")}</p>
      )}
      {!state.loading && !state.error && count > 0 && (
        <>
          <p className="text-sm text-muted-foreground">{t("Admin.StocktakeScope.uncountedHint")}</p>
          <div className="overflow-x-auto max-h-80 overflow-y-auto border border-border rounded-lg">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground bg-muted/30 sticky top-0">
                <tr>
                  <th scope="col" className="text-left px-3 py-2 font-medium">{t("Admin.StocktakeScope.columnItem")}</th>
                  <th scope="col" className="text-left px-3 py-2 font-medium">{t("Admin.StocktakeScope.columnSku")}</th>
                  <th scope="col" className="text-right px-3 py-2 font-medium">{t("Admin.StocktakeScope.columnOnHand")}</th>
                </tr>
              </thead>
              <tbody>
                {state.items.map((item) => (
                  <tr key={item.variant_id} className="border-t border-border">
                    <td className="px-3 py-2">{stockItemName(item)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{item.sku ?? ""}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{item.on_hand ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Checkbox
            label={t("Admin.StocktakeScope.uncountedConfirm").replace("{count}", String(count))}
            checked={state.confirmed}
            disabled={disabled}
            onChange={(e) => onConfirmedChange(e.currentTarget.checked)}
          />
          {!state.confirmed && (
            <p className="text-xs text-amber-700 dark:text-amber-300">{t("Admin.StocktakeScope.confirmFirst")}</p>
          )}
        </>
      )}
    </section>
  );
}
