import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { formatDateTime } from "@/lib/format-date";
import { CustomerDebtActions } from "@/components/admin/counter/CustomerDebtActions";
import { DebtEntryList, type DebtEntry } from "@/components/admin/counter/DebtEntryList";
import { LEG_LABEL_KEYS } from "@/components/admin/counter/SplitPaymentEditor";
import type { LegMethod } from "@/components/admin/counter/payments";
import { debtDays, isOverLimit, type TillCustomer } from "@/components/admin/counter/till-customers";
import { formatAzn } from "@/lib/format-money";
import { Money } from "@/components/ui/money";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Badge } from "@/components/ui/badge";

import { D_PANEL_TITLE } from "@/lib/design/d-classes";
import { StatTile } from "@/components/ui/stat-tile";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
interface CustomerCard extends TillCustomer {
  sales: { id: string; sale_number: number; posting_date: string; status: string; total_amount: number; counter_sale_payments: { method: string; amount: number }[] }[];
  entries: DebtEntry[];
}

const legLabel = (m: string) => LEG_LABEL_KEYS[m as LegMethod] ?? m;

// One till customer's debt (S6 AC 15-18): what they owe, the sales on debt and every repayment or write-off.
export default function CounterCustomerPage({ id }: { id: string }) {
  const { t } = useI18n();
  const { can, isOwner } = useAdminRole();
  // #541: receipts of other cashiers need money.view (GET /admin/counter/sales/:id strips them otherwise).
  const seesReceipts = can("money.view");
  const [card, setCard] = useState<CustomerCard | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    adminJson<CustomerCard>(apiUrl(`/admin/counter/customers/${id}`))
      .then((c) => {
        setCard(c);
        setError(null);
      })
      .catch(() => setError(t("Admin.Counter.customerNotFound")));
  }, [id, t]);
  useEffect(load, [load]);

  if (error) return <p role="alert" className="d-fade rounded-[10px] bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>;
  if (!card) return <p role="status" className="text-sm text-muted-foreground">{t("Admin.Common.loading")}</p>;

  const backToDebts = { href: "/admin/counter/debts", label: t("Admin.Counter.debtsTitle") };
  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        back={backToDebts}
        title={card.name}
        subtitle={<span className="tabular">{card.phone}</span>}
      />
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile inList index={0} size="lg" label={t("Admin.Counter.debtColBalance")}
          value={<Money value={card.balance} className="whitespace-nowrap text-xl sm:text-2xl xl:text-[28px]" />} />
        <StatTile inList index={1} label={t("Admin.Counter.debtColLimit")}
          value={<Money value={card.effective_limit} className="whitespace-nowrap text-lg sm:text-xl xl:text-2xl" />}
          hint={card.own_limit === null ? t("Admin.Counter.limitDefault") : undefined} />
        <StatTile inList index={2} label={t("Admin.Counter.debtColSince")} value={debtDays(card.owed_since) === null ? "—" : t("Admin.Counter.debtDays").replace("{n}", String(debtDays(card.owed_since)))}
          hint={card.owed_since ? formatDateTime(card.owed_since) : undefined} size="sm" />
        <StatTile inList index={3} label={t("Admin.Counter.debtColPaid")}
          value={<Money value={card.paid_total} className="whitespace-nowrap text-lg sm:text-xl xl:text-2xl" />} />
      </dl>
      {isOverLimit(card) && (
        <Notice tone="warning">{t("Admin.Counter.customerOverLimit").replace("{amount}", formatAzn(card.balance - card.effective_limit))}</Notice>
      )}
      {card.overdue && <Notice tone="warning" role={undefined} className="font-semibold">{t("Admin.Counter.debtOverdue")}</Notice>}

      <CustomerDebtActions customer={card} canRepay={can("counter.manage")} canWriteOff={can("money.out")} canSetLimit={isOwner} onDone={load} />

      <Panel title={t("Admin.Counter.customerSales")}>
        <ul className="divide-y divide-border text-sm">
          {card.sales.length === 0 && <li className="py-3 text-muted-foreground">{t("Admin.Common.noResults")}</li>}
          {card.sales.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              {/* S6 audit m2: a seller sees the card's debt sales (AC 15) to collect them; receipts stay the owner's. */}
              {seesReceipts ? <Link href={`/admin/counter/receipt/${s.id}`} className="d-link tabular font-semibold text-ink">#{s.sale_number}</Link> : <span className="tabular font-semibold text-ink">#{s.sale_number}</span>}
              <span className="text-text-2">{formatDateTime(s.posting_date)}</span>
              <span className="tabular ml-auto text-ink">{s.counter_sale_payments.map((p) => `${t(legLabel(p.method))} ${formatAzn(p.amount)}`).join(" + ")}</span>
              {s.status === "voided" && <Badge variant="neutral">{t("Admin.Counter.statusVoided")}</Badge>}
              {s.status === "needs_owner" && <Badge variant="warning">{t("Admin.Counter.statusNeedsOwner")}</Badge>}
            </li>
          ))}
        </ul>
      </Panel>
      <section className="space-y-3">
        <h2 className={D_PANEL_TITLE}>{t("Admin.Counter.customerEntries")}</h2>
        <DebtEntryList entries={card.entries} canReverse={can("money.out")} onDone={load} />
      </section>
    </div>
  );
}
