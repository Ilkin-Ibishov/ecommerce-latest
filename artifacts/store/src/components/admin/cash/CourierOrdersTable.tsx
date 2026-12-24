import { Checkbox } from "@/components/ui/checkbox";
import { Money } from "@/components/ui/money";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import type { MobileRow } from "@/components/admin/MobileRows";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n/context";

export interface SettleOrder {
  order_id: string; customer_name: string | null; customer_phone: string | null; delivered_at: string; due: number;
}
export type SettleMethod = "cash" | "card";
export type Selection = Record<string, SettleMethod | undefined>;

// The courier's delivered orders still to settle (S7 AC 14): tick the ones in this hand-over and say how each
// customer paid the courier. Only cash lines count toward the cash the courier should hand over.
export function CourierOrdersTable({ rows, loading, selection, onChange }: {
  rows: SettleOrder[];
  loading: boolean;
  selection: Selection;
  onChange: (next: Selection) => void;
}) {
  const { t } = useI18n();
  const set = (id: string, m: SettleMethod | undefined) => onChange({ ...selection, [id]: m });
  const picked = rows.filter((r) => selection[r.order_id] !== undefined).length;
  // Pul audit 2026-12-24: a courier often brings every order at once; one tap ticks them all as cash.
  const selectAll = () => onChange(Object.fromEntries(rows.map((r) => [r.order_id, selection[r.order_id] ?? "cash"])));
  const include = (r: SettleOrder) => (
    <Checkbox label={<span className="sr-only">{`${t("Admin.Cash.colInclude")}: ${r.customer_name ?? r.order_id}`}</span>}
      checked={selection[r.order_id] !== undefined}
      onChange={(e) => set(r.order_id, e.target.checked ? "cash" : undefined)} />
  );
  const method = (r: SettleOrder) => selection[r.order_id] === undefined ? null : (
    <SegmentedControl aria-label={t("Admin.Cash.colMethod")} value={selection[r.order_id] ?? null}
      onValueChange={(m) => set(r.order_id, m)}
      options={[{ value: "cash", label: t("Admin.Cash.methodCash") }, { value: "card", label: t("Admin.Cash.methodCard") }]} />
  );
  const columns: Column<SettleOrder>[] = [
    { key: "include", header: t("Admin.Cash.colInclude"), cell: include },
    { key: "date", header: t("Admin.Cash.colDate"), cell: (r) => formatDateTime(r.delivered_at) },
    { key: "customer", header: t("Admin.Cash.colCustomer"), cell: (r) => [r.customer_name, r.customer_phone].filter(Boolean).join(" · ") || "—" },
    { key: "due", header: t("Admin.Cash.colDue"), align: "right", cell: (r) => <Money value={r.due} /> },
    { key: "method", header: t("Admin.Cash.colMethod"), cell: (r) => method(r) ?? "—" },
  ];
  const mobileRow = (r: SettleOrder): MobileRow => ({
    lead: include(r), title: r.customer_name ?? "—", amount: <Money value={r.due} />,
    meta: [formatDateTime(r.delivered_at), r.customer_phone], footer: method(r),
  });
  return (
    <div className="space-y-2">
      {rows.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {picked < rows.length && (
            <Button type="button" size="sm" variant="outline" onClick={selectAll}>
              {t("Admin.Cash.selectAll").replace("{n}", String(rows.length))}
            </Button>
          )}
          {picked > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => onChange({})}>{t("Admin.Cash.clearSelection")}</Button>}
        </div>
      )}
      <DataTable columns={columns} rows={rows} loading={loading} getRowKey={(r) => r.order_id} mobileRow={mobileRow}
        empty={<TableEmptyState colSpan={columns.length} message={t("Admin.Cash.ordersEmpty")} />} />
    </div>
  );
}
