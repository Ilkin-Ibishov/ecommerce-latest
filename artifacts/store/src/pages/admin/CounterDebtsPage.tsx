import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import type { MobileRow } from "@/components/admin/MobileRows";
import { Money } from "@/components/ui/money";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { StatTile } from "@/components/ui/stat-tile";
import { Badge } from "@/components/ui/badge";
import { debtDays, isOverLimit, type TillCustomer } from "@/components/admin/counter/till-customers";
import { formatAzn } from "@/lib/format-money";
import { Notice } from "@/components/ui/notice";

interface DebtsResponse { items: TillCustomer[]; open_debt: number; cap_enabled: boolean; cap_amount: number }

// "Borclar" (S6 AC 14-15): who owes the shop, oldest first, and the store's open debt against the owner's cap.
export default function CounterDebtsPage() {
  const { t } = useI18n();
  const [data, setData] = useState<DebtsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    adminJson<DebtsResponse>(apiUrl("/admin/counter/debts"))
      .then(setData)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : t("Admin.Common.error")))
      .finally(() => setLoading(false));
  }, [t]);
  useEffect(load, [load]);

  const daysText = (since: string | null) => {
    const n = debtDays(since);
    return n === null ? "—" : t("Admin.Counter.debtDays").replace("{n}", String(n));
  };
  // The store's cap (S6): warn from 90% so the owner collects before the till starts refusing debt sales.
  const capShare = data?.cap_enabled && data.cap_amount > 0 ? Math.round((data.open_debt / data.cap_amount) * 100) : 0;
  const columns: Column<TillCustomer>[] = [
    {
      key: "name",
      header: t("Admin.Counter.debtColCustomer"),
      cell: (c) => <Link href={`/admin/counter/customers/${c.customer_id}`} className="d-link font-semibold text-ink">{c.name}</Link>,
    },
    { key: "phone", header: t("Admin.Counter.customerPhone"), className: "tabular text-text-2 whitespace-nowrap", cell: (c) => c.phone },
    {
      key: "balance", header: t("Admin.Counter.debtColBalance"), align: "right",
      cell: (c) => (
        <span className="inline-flex flex-wrap items-center justify-end gap-2">
          {isOverLimit(c) && <Badge variant="warning">{t("Admin.Counter.debtOverLimit")}</Badge>}
          <Money value={c.balance} className="font-semibold text-ink" />
        </span>
      ),
    },
    { key: "limit", header: t("Admin.Counter.debtColLimit"), align: "right", cell: (c) => <Money value={c.effective_limit} className="text-text-2" /> },
    {
      key: "since",
      header: t("Admin.Counter.debtColSince"),
      cell: (c) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="text-ink">{daysText(c.owed_since)}</span>
          {c.owed_since && <span className="text-xs text-text-2">{formatDateTime(c.owed_since)}</span>}
          {c.overdue && <Badge variant="danger">{t("Admin.Counter.debtOverdue")}</Badge>}
        </span>
      ),
    },
  ];
  const mobileRow = (c: TillCustomer): MobileRow => ({
    title: <Link href={`/admin/counter/customers/${c.customer_id}`} className="d-link font-semibold text-ink">{c.name}</Link>,
    amount: <Money value={c.balance} />,
    aside: c.overdue ? <Badge variant="danger">{t("Admin.Counter.debtOverdue")}</Badge>
      : isOverLimit(c) ? <Badge variant="warning">{t("Admin.Counter.debtOverLimit")}</Badge> : undefined,
    meta: [daysText(c.owed_since), c.phone, c.effective_limit > 0 ? <>{t("Admin.Counter.debtColLimit")} <Money value={c.effective_limit} /></> : null],
  });

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        back={{ href: "/admin/counter", label: t("Admin.Counter.backToCounter") }}
        title={t("Admin.Counter.debtsTitle")}
        subtitle={t("Admin.SellUi.debtsSubtitle")}
      />
      {data && (
        <div className="grid grid-cols-2 gap-3 md:max-w-xl">
          <StatTile
            index={0}
            label={t("Admin.SellUi.openDebtLabel")}
            value={<Money value={data.open_debt} />}
            hint={data.cap_enabled ? t("Admin.Counter.openDebtCap").replace("{amount}", formatAzn(data.cap_amount)) : undefined}
          />
          <StatTile index={1} label={t("Admin.SellUi.debtorsLabel")} value={data.items.length} />
        </div>
      )}
      {capShare >= 90 && <Notice tone="warning">{t("Admin.Counter.openDebtCapNear").replace("{pct}", String(capShare))}</Notice>}
      <DataTable
        columns={columns}
        rows={data?.items ?? []}
        loading={loading}
        error={error}
        onRetry={load}
        getRowKey={(c) => c.customer_id}
        mobileRow={mobileRow}
        empty={<TableEmptyState colSpan={columns.length} message={t("Admin.Counter.noDebts")} />}
      />
    </div>
  );
}
