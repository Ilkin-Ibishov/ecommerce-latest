import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import type { TillCustomer } from "@/components/admin/counter/till-customers";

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

  const columns: Column<TillCustomer>[] = [
    {
      key: "name",
      header: t("Admin.Counter.debtColCustomer"),
      cell: (c) => <Link href={`/admin/counter/customers/${c.customer_id}`} className="text-brand underline">{c.name}</Link>,
    },
    { key: "phone", header: t("Admin.Counter.customerPhone"), cell: (c) => c.phone },
    { key: "balance", header: t("Admin.Counter.debtColBalance"), align: "right", cell: (c) => `${c.balance.toFixed(2)} AZN` },
    { key: "limit", header: t("Admin.Counter.debtColLimit"), align: "right", cell: (c) => `${c.effective_limit.toFixed(2)} AZN` },
    {
      key: "since",
      header: t("Admin.Counter.debtColSince"),
      cell: (c) => (
        <>
          {c.owed_since ? formatDateTime(c.owed_since) : "—"}
          {c.overdue && <span className="ml-2 font-semibold text-destructive">{t("Admin.Counter.debtOverdue")}</span>}
        </>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("Admin.Counter.debtsTitle")}</h1>
        <Link href="/admin/counter" className="text-sm text-brand underline">{t("Admin.Counter.backToCounter")}</Link>
      </div>
      {data && (
        <p className="text-sm">
          {t("Admin.Counter.openDebtTotal").replace("{amount}", data.open_debt.toFixed(2))}
          {data.cap_enabled && ` · ${t("Admin.Counter.openDebtCap").replace("{amount}", data.cap_amount.toFixed(2))}`}
        </p>
      )}
      <DataTable
        columns={columns}
        rows={data?.items ?? []}
        loading={loading}
        error={error}
        onRetry={load}
        getRowKey={(c) => c.customer_id}
        empty={<TableEmptyState colSpan={columns.length} message={t("Admin.Counter.noDebts")} />}
      />
    </div>
  );
}
