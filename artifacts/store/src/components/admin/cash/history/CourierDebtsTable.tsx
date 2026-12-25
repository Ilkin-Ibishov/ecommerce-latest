import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import type { MobileRow } from "@/components/admin/MobileRows";
import { useI18n } from "@/lib/i18n/context";
import { cashPost } from "../cash-api";
import { useCashAction } from "../use-cash-action";
import { useCashList } from "../use-cash-list";
import { useReasonDialog } from "../use-reason-dialog";

interface DebtRow {
  courier_id: string; full_name: string; phone: string | null; shortfall_total: number; debt_paid_total: number;
  written_off_total: number; balance: number;
}

// What each courier still owes in cash (S7 AC 16-17, rules §6): it is never a customer's debt, it is paid
// first from a courier's extra cash, and only the owner writes it off, with a reason.
export function CourierDebtsTable({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const { t } = useI18n();
  const { can } = useAdminRole(); // #541: writing off courier debt needs money.out
  const { rows, loading, error, reload } = useCashList<DebtRow>("/admin/couriers/cash", refreshKey);
  const { busy, message, run } = useCashAction();
  const { ask, dialog } = useReasonDialog();
  const writeOff = (r: DebtRow) => ask({
    title: `${t("Admin.Cash.writeOff")}: ${r.full_name}`, message: t("Admin.Cash.writeOffMessage"), destructive: true,
    amountLabel: t("Admin.Cash.writeOffAmount"),
    onConfirm: (reason, amount) => void run(() => cashPost(`/admin/couriers/${r.courier_id}/debt-write-offs`, { amount, reason }), () => {
      reload();
      onChanged();
      return { tone: "success", text: t("Admin.Cash.movementSaved") };
    }),
  });
  const action = (r: DebtRow) => r.balance <= 0 || !can("money.out") ? null : (
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => writeOff(r)}>{t("Admin.Cash.writeOff")}</Button>
  );
  const columns: Column<DebtRow>[] = [
    { key: "courier", header: t("Admin.Cash.colCourier"), cell: (r) => r.full_name },
    { key: "short", header: t("Admin.Cash.colShortfall"), align: "right", cell: (r) => <Money value={r.shortfall_total} /> },
    { key: "balance", header: t("Admin.Cash.colBalance"), align: "right", cell: (r) => <Money value={r.balance} className="font-semibold" /> },
    {
      key: "actions", header: t("Admin.Cash.colActions"),
      cell: (r) => action(r) ?? "—",
    },
  ];
  const mobileRow = (r: DebtRow): MobileRow => ({
    title: r.full_name, amount: <Money value={r.balance} />,
    meta: [r.phone, r.shortfall_total > 0 ? <>{t("Admin.Cash.colShortfall")} <Money value={r.shortfall_total} /></> : null],
    footer: action(r),
  });
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-[-0.02em] text-ink">{t("Admin.Cash.courierDebtsTitle")}</h2>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <DataTable columns={columns} rows={rows} loading={loading} error={error} onRetry={reload} getRowKey={(r) => r.courier_id} mobileRow={mobileRow}
        empty={<TableEmptyState colSpan={columns.length} message={t("Admin.Cash.emptyCouriers")} />} />
      {dialog}
    </section>
  );
}
