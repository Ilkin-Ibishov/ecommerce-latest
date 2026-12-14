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
import type { TillCustomer } from "@/components/admin/counter/till-customers";

interface CustomerCard extends TillCustomer {
  sales: { id: string; sale_number: number; posting_date: string; status: string; total_amount: number; counter_sale_payments: { method: string; amount: number }[] }[];
  entries: DebtEntry[];
}

const legLabel = (m: string) => LEG_LABEL_KEYS[m as LegMethod] ?? m;

// One till customer's debt (S6 AC 15-18): what they owe, the sales on debt and every repayment or write-off.
export default function CounterCustomerPage({ id }: { id: string }) {
  const { t } = useI18n();
  const { isAdmin: isOwner } = useAdminRole();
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

  if (error) return <p role="alert" className="text-destructive">{error}</p>;
  if (!card) return <p className="text-muted-foreground">{t("Admin.Common.loading")}</p>;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{card.name} · {card.phone}</h1>
        <Link href="/admin/counter/debts" className="text-sm text-brand underline">{t("Admin.Counter.debtsTitle")}</Link>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
        <div><dt className="text-muted-foreground">{t("Admin.Counter.debtColBalance")}</dt><dd className="text-xl font-bold">{card.balance.toFixed(2)} AZN</dd></div>
        <div><dt className="text-muted-foreground">{t("Admin.Counter.debtColLimit")}</dt><dd>{card.effective_limit.toFixed(2)} AZN{card.own_limit === null && ` (${t("Admin.Counter.limitDefault")})`}</dd></div>
        <div><dt className="text-muted-foreground">{t("Admin.Counter.debtColSince")}</dt><dd>{card.owed_since ? formatDateTime(card.owed_since) : "—"}</dd></div>
        <div><dt className="text-muted-foreground">{t("Admin.Counter.debtColPaid")}</dt><dd>{card.paid_total.toFixed(2)} AZN</dd></div>
      </dl>
      {card.overdue && <p className="font-semibold text-destructive">{t("Admin.Counter.debtOverdue")}</p>}

      <CustomerDebtActions customer={card} isOwner={isOwner} onDone={load} />

      <section>
        <h2 className="mb-2 font-semibold">{t("Admin.Counter.customerSales")}</h2>
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {card.sales.length === 0 && <li className="p-3 text-muted-foreground">{t("Admin.Common.noResults")}</li>}
          {card.sales.map((s) => (
            <li key={s.id} className="flex flex-wrap justify-between gap-2 p-3">
              {/* S6 audit m2: a seller sees the card's debt sales (AC 15) to collect them; receipts stay the owner's. */}
              {isOwner ? <Link href={`/admin/counter/receipt/${s.id}`} className="text-brand underline">#{s.sale_number}</Link> : <span>#{s.sale_number}</span>}
              <span>{formatDateTime(s.posting_date)}</span>
              <span>{s.counter_sale_payments.map((p) => `${t(legLabel(p.method))} ${Number(p.amount).toFixed(2)}`).join(" + ")}</span>
              <span>{s.status === "voided" ? t("Admin.Counter.statusVoided") : s.status === "needs_owner" ? t("Admin.Counter.statusNeedsOwner") : ""}</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 font-semibold">{t("Admin.Counter.customerEntries")}</h2>
        <DebtEntryList entries={card.entries} isOwner={isOwner} onDone={load} />
      </section>
    </div>
  );
}
