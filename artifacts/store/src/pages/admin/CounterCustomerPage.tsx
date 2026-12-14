import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { formatDateTime } from "@/lib/format-date";
import { CustomerDebtActions } from "@/components/admin/counter/CustomerDebtActions";
import { LEG_LABEL_KEYS } from "@/components/admin/counter/SplitPaymentEditor";
import type { LegMethod } from "@/components/admin/counter/payments";
import type { TillCustomer } from "@/components/admin/counter/till-customers";

interface CustomerCard extends TillCustomer {
  sales: { id: string; sale_number: number; posting_date: string; status: string; total_amount: number; counter_sale_payments: { method: string; amount: number }[] }[];
  entries: { id: string; kind: "repayment" | "write_off"; amount: number; method: string | null; reason: string | null; created_at: string; actor: { full_name: string | null } | null }[];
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
              <Link href={`/admin/counter/receipt/${s.id}`} className="text-brand underline">#{s.sale_number}</Link>
              <span>{formatDateTime(s.posting_date)}</span>
              <span>{s.counter_sale_payments.map((p) => `${t(legLabel(p.method))} ${Number(p.amount).toFixed(2)}`).join(" + ")}</span>
              <span>{s.status === "voided" ? t("Admin.Counter.statusVoided") : s.status === "needs_owner" ? t("Admin.Counter.statusNeedsOwner") : ""}</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 font-semibold">{t("Admin.Counter.customerEntries")}</h2>
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {card.entries.length === 0 && <li className="p-3 text-muted-foreground">{t("Admin.Common.noResults")}</li>}
          {card.entries.map((e) => (
            <li key={e.id} className="flex flex-wrap justify-between gap-2 p-3">
              <span>{e.kind === "repayment" ? `${t("Admin.Counter.repaymentTitle")} · ${t(legLabel(e.method ?? ""))}` : `${t("Admin.Counter.writeOffTitle")} · ${e.reason ?? ""}`}</span>
              <span className="tabular-nums">{Number(e.amount).toFixed(2)} AZN</span>
              <span className="text-muted-foreground">{formatDateTime(e.created_at)} · {e.actor?.full_name ?? ""}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
