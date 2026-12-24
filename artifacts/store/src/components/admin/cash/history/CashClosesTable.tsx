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
interface CloseRow {
  id: string; kind: "start" | "close"; closed_at: string; expected_amount: number; counted_amount: number;
  difference: number; first_difference: number | null; kept_amount: number; taken_out_amount: number; reason: string | null; needs_owner: boolean;
  approved_at: string | null; closed_by_user: Named | null; taken_by_user: Named | null;
}

// Every start and close of the box (S7 AC 8, 13): a seller's close over 5 AZN waits here for the owner.
export function CashClosesTable() {
  const { t } = useI18n();
  const { can } = useAdminRole(); // #541: approving a close over tolerance needs money.manage
  const { rows, loading, error, reload } = useCashList<CloseRow>("/admin/cash/closes");
  const { busy, message, run } = useCashAction();
  const { ask, dialog } = useReasonDialog();
  const approve = (id: string) => ask({
    title: t("Admin.Cash.approveTitle"), message: t("Admin.Cash.approveMessage"), optionalNote: true,
    onConfirm: (note) => void run(() => cashPost(`/admin/cash/closes/${id}/approve`, note ? { note } : {}), () => {
      reload();
      return { tone: "success", text: t("Admin.Cash.approved") };
    }),
  });
  const status = (r: CloseRow) => !r.needs_owner ? null : r.approved_at ? t("Admin.Cash.approved")
    : !can("money.manage") ? t("Admin.Cash.awaitingApproval") : (
      <Button type="button" size="sm" disabled={busy} onClick={() => approve(r.id)}>{t("Admin.Cash.approve")}</Button>
    );
  const columns: Column<CloseRow>[] = [
    { key: "date", header: t("Admin.Cash.colDate"), cell: (r) => formatDateTime(r.closed_at) },
    { key: "kind", header: t("Admin.Cash.colKind"), cell: (r) => t(r.kind === "start" ? "Admin.Cash.kindStart" : "Admin.Cash.kindClose") },
    { key: "by", header: t("Admin.Cash.colBy"), cell: (r) => r.closed_by_user?.full_name ?? "—" },
    { key: "expected", header: t("Admin.Cash.colExpected"), align: "right", cell: (r) => <Money value={r.expected_amount} /> },
    { key: "counted", header: t("Admin.Cash.colCounted"), align: "right", cell: (r) => <Money value={r.counted_amount} /> },
    { key: "diff", header: t("Admin.Cash.colDifference"), align: "right", cell: (r) => <Money value={r.difference} signed tone="auto" /> },
    {
      // The first count, when a recount changed it: a gap the seller counted away still shows here.
      key: "first", header: t("Admin.Cash.colFirstDifference"), align: "right",
      cell: (r) => r.first_difference === null || r.first_difference === r.difference ? "—" : <Money value={r.first_difference} signed tone="auto" />,
    },
    { key: "kept", header: t("Admin.Cash.colKept"), align: "right", cell: (r) => <Money value={r.kept_amount} /> },
    {
      key: "taken", header: t("Admin.Cash.colTakenOut"), align: "right",
      cell: (r) => <><Money value={r.taken_out_amount} />{r.taken_by_user?.full_name ? ` · ${r.taken_by_user.full_name}` : ""}</>,
    },
    { key: "reason", header: t("Admin.Cash.colReason"), cell: (r) => r.reason ?? "—" },
    {
      key: "status", header: t("Admin.Cash.colStatus"),
      cell: (r) => status(r) ?? "—",
    },
  ];
  const mobileRow = (r: CloseRow): MobileRow => ({
    title: t(r.kind === "start" ? "Admin.Cash.kindStart" : "Admin.Cash.kindClose"),
    amount: <Money value={r.counted_amount} />,
    aside: r.difference !== 0 ? <Money value={r.difference} signed tone="auto" className="text-[13px]" /> : undefined,
    meta: [
      formatDateTime(r.closed_at), r.closed_by_user?.full_name,
      r.taken_out_amount > 0 ? <>{t("Admin.Cash.colTakenOut")} <Money value={r.taken_out_amount} /></> : null,
      <>{t("Admin.Cash.colKept")} <Money value={r.kept_amount} /></>, r.reason,
    ],
    footer: status(r),
  });
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-[-0.02em] text-ink">{t("Admin.Cash.closesTitle")}</h2>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <DataTable columns={columns} rows={rows} loading={loading} error={error} onRetry={reload} getRowKey={(r) => r.id} mobileRow={mobileRow}
        empty={<TableEmptyState colSpan={columns.length} message={t("Admin.Cash.emptyCloses")} />} />
      {dialog}
    </section>
  );
}
