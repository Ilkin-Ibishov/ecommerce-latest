import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import type { MobileRow } from "@/components/admin/MobileRows";
import { formatDateTime } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n/context";
import { cashPost } from "../cash-api";
import { useCashAction } from "../use-cash-action";
import { useCashList } from "../use-cash-list";
import { useReasonDialog } from "../use-reason-dialog";

interface Named { full_name: string | null }
interface MovementRow {
  id: string; kind: "top_up" | "owner_take_out" | "deposit_refund" | "reversal"; amount: number; reason: string;
  reverses_id: string | null; created_at: string; person: Named | null; actor: Named | null;
}

const KIND_KEYS = {
  top_up: "Admin.Cash.kindTopUp",
  owner_take_out: "Admin.Cash.kindTakeOut",
  deposit_refund: "Admin.Cash.kindRefund",
  reversal: "Admin.Cash.kindReversal",
} as const;

// Cash put in or taken out (S7 AC 9-12): a wrong one is never edited, the owner reverses it once with a reason.
export function CashMovementsTable() {
  const { t } = useI18n();
  const { can } = useAdminRole(); // #541: reversing a cash movement needs money.out
  const { rows, loading, error, reload } = useCashList<MovementRow>("/admin/cash/movements");
  const { busy, message, run } = useCashAction();
  const { ask, dialog } = useReasonDialog();
  const reversed = new Set(rows.map((r) => r.reverses_id).filter(Boolean));
  const reverse = (id: string) => ask({
    title: t("Admin.Cash.reverseTitle"), message: t("Admin.Cash.reverseMessage"), destructive: true,
    onConfirm: (reason) => void run(() => cashPost(`/admin/cash/movements/${id}/reverse`, { reason }), () => {
      reload();
      return { tone: "success", text: t("Admin.Cash.movementSaved") };
    }),
  });
  const canReverse = (r: MovementRow) => r.kind !== "reversal" && !reversed.has(r.id) && can("money.out");
  const reverseButton = (r: MovementRow) => (
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => reverse(r.id)}>{t("Admin.Cash.reverse")}</Button>
  );
  const columns: Column<MovementRow>[] = [
    { key: "date", header: t("Admin.Cash.colDate"), cell: (r) => formatDateTime(r.created_at) },
    { key: "kind", header: t("Admin.Cash.colKind"), cell: (r) => t(KIND_KEYS[r.kind]) },
    { key: "amount", header: t("Admin.Cash.colAmount"), align: "right", cell: (r) => <Money value={r.amount} /> },
    { key: "person", header: t("Admin.Cash.colPerson"), cell: (r) => r.person?.full_name ?? "—" },
    { key: "by", header: t("Admin.Cash.colBy"), cell: (r) => r.actor?.full_name ?? "—" },
    { key: "reason", header: t("Admin.Cash.colReason"), cell: (r) => r.reason },
    {
      key: "actions", header: t("Admin.Cash.colActions"),
      cell: (r) => canReverse(r) ? reverseButton(r) : "—",
    },
  ];
  const mobileRow = (r: MovementRow): MobileRow => ({
    title: t(KIND_KEYS[r.kind]), amount: <Money value={r.amount} />, struck: reversed.has(r.id),
    meta: [formatDateTime(r.created_at), r.person?.full_name, r.reason],
    footer: canReverse(r) ? reverseButton(r) : undefined,
  });
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-[-0.02em] text-ink">{t("Admin.Cash.movementsTitle")}</h2>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <DataTable columns={columns} rows={rows} loading={loading} error={error} onRetry={reload} getRowKey={(r) => r.id} mobileRow={mobileRow}
        empty={<TableEmptyState colSpan={columns.length} message={t("Admin.Cash.emptyMovements")} />} />
      {dialog}
    </section>
  );
}
