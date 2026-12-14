import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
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
import { Money } from "@/components/ui/money";
import { cn } from "@/lib/utils";
import { SellPageHeader } from "@/components/admin/sell-ui/SellPageHeader";
import { StatusBadge } from "@/components/admin/sell-ui/StatusBadge";
import { PANEL, PANEL_TITLE } from "@/components/admin/sell-ui/panel-classes";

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

  if (error) return <p role="alert" className="d-fade rounded-[10px] bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>;
  if (!card) return <p role="status" className="text-sm text-muted-foreground">{t("Admin.Common.loading")}</p>;

  const backToDebts = { href: "/admin/counter/debts", label: t("Admin.Counter.debtsTitle") };
  return (
    <div className="space-y-5 md:space-y-6">
      <SellPageHeader
        back={backToDebts}
        title={card.name}
        subtitle={<span className="tabular">{card.phone}</span>}
      />
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatBlock index={0} emphasis label={t("Admin.Counter.debtColBalance")} value={<Money value={card.balance} />} />
        <StatBlock index={1} label={t("Admin.Counter.debtColLimit")}
          value={<Money value={card.effective_limit} />}
          hint={card.own_limit === null ? t("Admin.Counter.limitDefault") : undefined} />
        <StatBlock index={2} label={t("Admin.Counter.debtColSince")} value={card.owed_since ? formatDateTime(card.owed_since) : "—"} small />
        <StatBlock index={3} label={t("Admin.Counter.debtColPaid")} value={<Money value={card.paid_total} />} />
      </dl>
      {card.overdue && <p className="rounded-[10px] bg-warning/10 px-4 py-3 text-sm font-semibold text-warning">{t("Admin.Counter.debtOverdue")}</p>}

      <CustomerDebtActions customer={card} isOwner={isOwner} onDone={load} />

      <section className={PANEL}>
        <h2 className={cn(PANEL_TITLE, "mb-3")}>{t("Admin.Counter.customerSales")}</h2>
        <ul className="divide-y divide-border text-sm">
          {card.sales.length === 0 && <li className="py-3 text-muted-foreground">{t("Admin.Common.noResults")}</li>}
          {card.sales.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              {/* S6 audit m2: a seller sees the card's debt sales (AC 15) to collect them; receipts stay the owner's. */}
              {isOwner ? <Link href={`/admin/counter/receipt/${s.id}`} className="d-link tabular font-semibold text-ink">#{s.sale_number}</Link> : <span className="tabular font-semibold text-ink">#{s.sale_number}</span>}
              <span className="text-text-2">{formatDateTime(s.posting_date)}</span>
              <span className="tabular ml-auto text-ink">{s.counter_sale_payments.map((p) => `${t(legLabel(p.method))} ${Number(p.amount).toFixed(2)}`).join(" + ")}</span>
              {s.status === "voided" && <StatusBadge tone="neutral">{t("Admin.Counter.statusVoided")}</StatusBadge>}
              {s.status === "needs_owner" && <StatusBadge tone="warning">{t("Admin.Counter.statusNeedsOwner")}</StatusBadge>}
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-3">
        <h2 className={PANEL_TITLE}>{t("Admin.Counter.customerEntries")}</h2>
        <DebtEntryList entries={card.entries} isOwner={isOwner} onDone={load} />
      </section>
    </div>
  );
}

function StatBlock({ label, value, hint, index, emphasis, small }: {
  label: ReactNode; value: ReactNode; hint?: ReactNode; index: number; emphasis?: boolean; small?: boolean;
}) {
  return (
    <div className="d-rise flex min-w-0 flex-col gap-1 rounded-2xl bg-muted p-4" style={{ "--i": index } as CSSProperties}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={cn("tabular font-semibold tracking-[-0.02em] text-ink", emphasis ? "text-2xl md:text-[28px]" : small ? "text-base" : "text-xl")}>{value}</dd>
      {hint && <dd className="text-[13px] text-muted-foreground">{hint}</dd>}
    </div>
  );
}
