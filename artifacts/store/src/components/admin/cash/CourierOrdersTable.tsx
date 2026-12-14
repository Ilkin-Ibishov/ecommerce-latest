import { Checkbox } from "@/components/ui/checkbox";
import { Money } from "@/components/ui/money";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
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
  const columns: Column<SettleOrder>[] = [
    {
      key: "include", header: t("Admin.Cash.colInclude"),
      cell: (r) => (
        <Checkbox label={<span className="sr-only">{`${t("Admin.Cash.colInclude")}: ${r.customer_name ?? r.order_id}`}</span>}
          checked={selection[r.order_id] !== undefined}
          onChange={(e) => set(r.order_id, e.target.checked ? "cash" : undefined)} />
      ),
    },
    { key: "date", header: t("Admin.Cash.colDate"), cell: (r) => formatDateTime(r.delivered_at) },
    { key: "customer", header: t("Admin.Cash.colCustomer"), cell: (r) => [r.customer_name, r.customer_phone].filter(Boolean).join(" · ") || "—" },
    { key: "due", header: t("Admin.Cash.colDue"), align: "right", cell: (r) => <Money value={r.due} /> },
    {
      key: "method", header: t("Admin.Cash.colMethod"),
      cell: (r) => selection[r.order_id] === undefined ? "—" : (
        <SegmentedControl aria-label={t("Admin.Cash.colMethod")} value={selection[r.order_id] ?? null}
          onValueChange={(m) => set(r.order_id, m)}
          options={[{ value: "cash", label: t("Admin.Cash.methodCash") }, { value: "card", label: t("Admin.Cash.methodCard") }]} />
      ),
    },
  ];
  return (
    <DataTable columns={columns} rows={rows} loading={loading} getRowKey={(r) => r.order_id}
      empty={<TableEmptyState colSpan={columns.length} message={t("Admin.Cash.ordersEmpty")} />} />
  );
}
