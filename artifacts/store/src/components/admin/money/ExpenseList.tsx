import { Money } from "@/components/ui/money";
import { MobileRows } from "@/components/admin/MobileRows";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { useI18n } from "@/lib/i18n/context";
import { formatDate } from "@/lib/format-date";
import { EXPENSE_CATEGORIES, type ExpenseRow } from "./money-api";
import { ReverseButton } from "./ReverseButton";

// The period's expenses, newest first (S8 AC 3): a reversed one stays listed and says so.
export function ExpenseList({ rows, onChanged }: { rows: ExpenseRow[]; onChanged: () => void }) {
  const { t } = useI18n();
  const phone = usePhoneLayout();
  return (
    <section className="space-y-2 rounded-2xl border border-border bg-card p-4 md:p-6">
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{t("Admin.Money.noExpenses")}</p> : phone ? (<>
        <h3 className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Money.expensesTitle")}</h3>
        <MobileRows rows={rows} getRowKey={(r) => r.id} label={t("Admin.Money.expensesTitle")} render={(r) => ({
          title: t(EXPENSE_CATEGORIES[r.category]), amount: <Money value={r.amount} />, struck: r.reversed,
          meta: [formatDate(r.spent_on), t(r.paid_from === "cash" ? "Admin.Money.paidCash" : "Admin.Money.paidBank"), r.note],
          footer: r.reversed ? <span className="text-[13px] text-muted-foreground">{t("Admin.Money.reversed")}</span>
            : <ReverseButton path={`/admin/expenses/${r.id}/reverse`} label={t("Admin.Money.reverse")} onDone={onChanged} />,
        })} />
      </>) : (
        <div tabIndex={0} role="region" aria-labelledby="expense-list-caption" className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption id="expense-list-caption" className="pb-3 text-left text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Money.expensesTitle")}</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th scope="col" className="py-1">{t("Admin.Money.spentOnLabel")}</th>
                <th scope="col">{t("Admin.Money.categoryLabel")}</th>
                <th scope="col">{t("Admin.Money.paidFromLabel")}</th>
                <th scope="col">{t("Admin.Money.noteLabel")}</th>
                <th scope="col" className="text-right">{t("Admin.Cash.amountLabel")}</th>
                <th scope="col"><span className="sr-only">{t("Admin.Money.actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border align-top last:border-0">
                  <th scope="row" className="py-2.5 font-normal text-text-2">{formatDate(r.spent_on)}</th>
                  <td>{t(EXPENSE_CATEGORIES[r.category])}</td>
                  <td>{t(r.paid_from === "cash" ? "Admin.Money.paidCash" : "Admin.Money.paidBank")}</td>
                  <td className="max-w-xs break-words">{r.note}</td>
                  <td className={`py-2.5 text-right font-semibold text-ink ${r.reversed ? "line-through opacity-60" : ""}`}><Money value={r.amount} /></td>
                  <td className="pl-2">
                    {r.reversed ? <span className="text-muted-foreground">{t("Admin.Money.reversed")}</span>
                      : <ReverseButton path={`/admin/expenses/${r.id}/reverse`} label={t("Admin.Money.reverse")} onDone={onChanged} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
