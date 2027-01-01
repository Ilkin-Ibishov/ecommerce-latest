import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useI18n } from "@/lib/i18n/context";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Badge } from "@/components/ui/badge";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { CourierUnitAction, type CourierStep } from "./courier-units/CourierUnitAction";
import { orderLabel } from "@workspace/common";

// S4 (AC 7, 9): units still with a courier after a cancel at ready_for_dispatch, a refusal at delivery or refused
// lines. Staff and the owner receive them back; the owner marks units not returned and waives what is owed.
interface CourierUnitRow {
  order_id: string;
  /** #715: the store's running order number, shown as "#1001". */
  order_number?: number | null;
  item_id: string;
  product_title_snapshot?: string | null;
  sku_snapshot?: string | null;
  outstanding_quantity: number;
  owed_amount: number | null;
  customer_name: string | null;
}

const ERROR_KEYS: Record<string, string> = {
  courier_units_exceeded: "Admin.CourierUnits.err_courier_units_exceeded",
  waive_note_required: "Admin.CourierUnits.err_waive_note_required",
  nothing_to_waive: "Admin.CourierUnits.err_nothing_to_waive",
  owner_only: "Admin.CourierUnits.err_owner_only",
  invalid_input: "Admin.CourierUnits.err_invalid_input",
};

export default function CourierUnitsPage() {
  const { t } = useI18n();
  const { can } = useAdminRole();
  // #541: what a courier owes is money (money.view); receive orders.manage, not returned money.manage, waive money.out.
  const seesOwed = can("money.view");
  const [rows, setRows] = useState<CourierUnitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ itemId: string; step: CourierStep } | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await adminFetch(apiUrl("/admin/courier-units"), { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(t("Admin.CourierUnits.loadFailed"));
      setRows(Array.isArray(data.items) ? data.items : []);
    } catch {
      setLoadError(t("Admin.CourierUnits.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const errorText = (code: unknown): string => t(ERROR_KEYS[String(code)] ?? "Admin.CourierUnits.actionFailed");

  const run = async (row: CourierUnitRow, step: CourierStep, body: Record<string, unknown>) => {
    setBusy(true);
    setActionError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/orders/${row.order_id}/courier-units/${step}`), {
        method: "POST",
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(errorText(data.error));
      } else {
        setOpen(null);
        // Apply the returned balance immediately, the refetch below brings the full server state.
        if (data && typeof data === "object" && "outstanding_quantity" in data) {
          setRows((prev) =>
            prev.flatMap((item) => {
              if (item.item_id !== row.item_id) return [item];
              const nextOutstanding = Number(
                (data as Partial<CourierUnitRow>).outstanding_quantity ?? item.outstanding_quantity,
              );
              const nextOwed =
                "owed_amount" in data
                  ? ((data as Partial<CourierUnitRow>).owed_amount ?? null)
                  : item.owed_amount;
              if (nextOutstanding <= 0 && Number(nextOwed ?? 0) <= 0) return [];
              return [{ ...item, outstanding_quantity: nextOutstanding, owed_amount: nextOwed }];
            }),
          );
        }
      }
    } catch {
      setActionError(t("Admin.Common.networkError"));
    } finally {
      // Also after a failure: the server may have recorded the step although the answer was lost (#783).
      await load();
      setBusy(false);
    }
  };

  const stepButton = (row: CourierUnitRow, step: CourierStep, labelKey: string) => (
    <button
      type="button"
      onClick={() => { setActionError(null); setOpen({ itemId: row.item_id, step }); }}
      className="d-press inline-flex min-h-11 items-center rounded-[10px] border border-input bg-background px-3 text-sm font-medium text-ink hover:bg-muted md:min-h-9"
    >
      {t(labelKey)}
    </button>
  );

  const columns: Column<CourierUnitRow>[] = [
    {
      key: "order",
      header: t("Admin.CourierUnits.columnOrder"),
      cell: (r) => <Link href={`/admin/orders/${r.order_id}`} className="d-link tabular font-mono text-xs font-semibold text-ink">{orderLabel({ id: r.order_id, order_number: r.order_number })}</Link>,
    },
    { key: "customer", header: t("Admin.CourierUnits.columnCustomer"), cell: (r) => r.customer_name ?? "" },
    {
      key: "item",
      header: t("Admin.CourierUnits.columnItem"),
      cell: (r) => [r.product_title_snapshot, r.sku_snapshot].filter(Boolean).join(" · "),
    },
    { key: "outstanding", header: t("Admin.CourierUnits.columnOutstanding"), align: "right", className: "tabular font-semibold text-ink", cell: (r) => r.outstanding_quantity },
    ...(seesOwed
      ? [{
          key: "owed",
          header: t("Admin.CourierUnits.columnOwed"),
          align: "right" as const,
          cell: (r: CourierUnitRow) =>
            Number(r.owed_amount ?? 0) > 0 ? (
              <Badge variant="danger">{t("Admin.CourierUnits.owedValue").replace("{amount}", Number(r.owed_amount).toFixed(2))}</Badge>
            ) : "",
        }]
      : []),
    {
      key: "actions",
      header: t("Admin.CourierUnits.columnActions"),
      cell: (r) =>
        open?.itemId === r.item_id ? (
          <CourierUnitAction
            step={open.step}
            itemId={r.item_id}
            outstanding={r.outstanding_quantity}
            busy={busy}
            onSubmit={(body) => void run(r, open.step, body)}
            onCancel={() => setOpen(null)}
          />
        ) : (
          <div className="flex gap-2 flex-wrap">
            {can("orders.manage") && r.outstanding_quantity > 0 && stepButton(r, "receive", "Admin.CourierUnits.receive")}
            {can("money.manage") && r.outstanding_quantity > 0 && stepButton(r, "not-returned", "Admin.CourierUnits.notReturned")}
            {can("money.out") && Number(r.owed_amount ?? 0) > 0 && stepButton(r, "waive", "Admin.CourierUnits.waive")}
          </div>
        ),
    },
  ];

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader title={t("Admin.CourierUnits.title")} subtitle={t("Admin.CourierUnits.subtitle")} />
      {actionError && <div role="alert" className="d-fade rounded-[10px] bg-destructive/10 px-4 py-3 text-sm text-destructive">{actionError}</div>}
      <DataTable
        columns={columns}
        rows={rows}
        loading={loading}
        error={loadError}
        onRetry={() => void load()}
        getRowKey={(r) => r.item_id}
        caption={t("Admin.CourierUnits.title")}
        empty={<TableEmptyState message={t("Admin.CourierUnits.empty")} colSpan={columns.length} />}
      />
    </div>
  );
}
