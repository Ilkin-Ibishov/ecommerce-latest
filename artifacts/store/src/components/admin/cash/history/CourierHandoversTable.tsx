import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import type { MobileRow } from "@/components/admin/MobileRows";
import { formatDateTime } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import { cashPost } from "../cash-api";
import { useCashAction } from "../use-cash-action";
import { useCashList } from "../use-cash-list";
import { useReasonDialog } from "../use-reason-dialog";

interface HandoverRow {
  id: string; status: "waiting_owner" | "confirmed" | "reopened"; accepted_at: string; expected_cash: number;
  cash_amount: number; card_amount: number; shortfall: number; debt_paid: number; extra_amount: number; courier: { full_name: string | null } | null;
  accepted_by_user: { full_name: string | null } | null;
}

const STATUS_KEYS = {
  waiting_owner: "Admin.Cash.waitingOwner",
  confirmed: "Admin.Cash.statusConfirmed",
  reopened: "Admin.Cash.statusReopened",
} as const;

// Cash taken from couriers (S7 AC 14-18, issue #280): a seller's hand-over waits for the owner, who confirms
// it or reopens it with a reason so its orders can be settled again. Extra cash is shown for the owner to check.
export function CourierHandoversTable({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const { t } = useI18n();
  const { can } = useAdminRole(); // #541: confirm and reopen need money.manage
  const { rows, loading, error, reload } = useCashList<HandoverRow>("/admin/courier-handovers", refreshKey);
  const { busy, message, run } = useCashAction();
  const { ask, dialog } = useReasonDialog();
  const after = () => { reload(); onChanged(); return { tone: "success" as const, text: t("Admin.Cash.movementSaved") }; };
  const confirm = (id: string) => run(() => cashPost(`/admin/courier-handovers/${id}/confirm`), after);
  const reopen = (id: string) => ask({
    title: t("Admin.Cash.reopen"), message: t("Admin.Cash.reopenMessage"), destructive: true,
    onConfirm: (reason) => void run(() => cashPost(`/admin/courier-handovers/${id}/reopen`, { reason }), after),
  });
  const actions = (r: HandoverRow) => r.status === "reopened" || !can("money.manage") ? null : (
    <div className="flex gap-2">
      {r.status === "waiting_owner" && (
        <Button type="button" size="sm" disabled={busy} onClick={() => confirm(r.id)}>{t("Admin.Cash.confirmHandover")}</Button>
      )}
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => reopen(r.id)}>{t("Admin.Cash.reopen")}</Button>
    </div>
  );
  const columns: Column<HandoverRow>[] = [
    { key: "date", header: t("Admin.Cash.colDate"), cell: (r) => formatDateTime(r.accepted_at) },
    { key: "courier", header: t("Admin.Cash.colCourier"), cell: (r) => r.courier?.full_name ?? "—" },
    { key: "by", header: t("Admin.Cash.colBy"), cell: (r) => r.accepted_by_user?.full_name ?? "—" },
    { key: "expected", header: t("Admin.Cash.colExpected"), align: "right", cell: (r) => <Money value={r.expected_cash} /> },
    { key: "cash", header: t("Admin.Cash.colCash"), align: "right", cell: (r) => <Money value={r.cash_amount} /> },
    { key: "card", header: t("Admin.Cash.colCard"), align: "right", cell: (r) => <Money value={r.card_amount} /> },
    { key: "short", header: t("Admin.Cash.colShortfall"), align: "right", cell: (r) => <Money value={r.shortfall} /> },
    { key: "debtPaid", header: t("Admin.Cash.colDebtPaid"), align: "right", cell: (r) => <Money value={r.debt_paid} /> },
    {
      key: "extra", header: t("Admin.Cash.colExtra"), align: "right",
      cell: (r) => <span className={r.extra_amount > 0 ? "font-semibold text-warning" : undefined}><Money value={r.extra_amount} /></span>,
    },
    { key: "status", header: t("Admin.Cash.colStatus"), cell: (r) => t(STATUS_KEYS[r.status]) },
    {
      key: "actions", header: t("Admin.Cash.colActions"),
      cell: (r) => actions(r) ?? "—",
    },
  ];
  const labelled = (key: TranslationKey, value: number, className?: string) => value > 0
    ? <span className={className}>{t(key)} <Money value={value} /></span> : null;
  const mobileRow = (r: HandoverRow): MobileRow => ({
    title: r.courier?.full_name ?? "—",
    amount: <Money value={r.cash_amount} />,
    aside: r.status === "confirmed" ? undefined : <span className="text-[13px] text-muted-foreground">{t(STATUS_KEYS[r.status])}</span>,
    meta: [
      formatDateTime(r.accepted_at),
      labelled("Admin.Cash.colCard", r.card_amount),
      labelled("Admin.Cash.colShortfall", r.shortfall, "text-destructive"),
      labelled("Admin.Cash.colDebtPaid", r.debt_paid),
      labelled("Admin.Cash.colExtra", r.extra_amount, "font-semibold text-warning"),
    ],
    footer: actions(r),
  });
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-[-0.02em] text-ink">{t("Admin.Cash.handoversTitle")}</h2>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <DataTable columns={columns} rows={rows} loading={loading} error={error} onRetry={reload} getRowKey={(r) => r.id} mobileRow={mobileRow}
        empty={<TableEmptyState colSpan={columns.length} message={t("Admin.Cash.emptyHandovers")} />} />
      {dialog}
    </section>
  );
}
