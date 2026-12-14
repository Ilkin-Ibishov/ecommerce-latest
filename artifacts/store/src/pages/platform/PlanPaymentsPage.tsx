/**
 * Plan payments: the platform owner confirms or rejects the plan invoices shops pay by hand
 * (design note platform-plan-payments, rules §7). Confirm and reject use the S15 routes
 * POST /platform/plan-invoices/:id/confirm and /reject; nothing new is decided here.
 */
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { decide, loadPending, type ActionError, type PendingPlanInvoice } from "@/lib/platform/plan-payments";
import { BTN, PlanPaymentRow, type RowAction } from "@/components/platform/PlanPaymentRow";

type Notice = { tone: "ok" | "error"; text: string } | null;

function day(iso: string | null, locale?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString(locale, { dateStyle: "medium" });
}

export default function PlanPaymentsPage() {
  const { t, locale } = useI18n();
  const [rows, setRows] = useState<PendingPlanInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [asking, setAsking] = useState<{ id: string; action: RowAction } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  const errorText: Record<ActionError, string> = {
    already_decided: t("Platform.planPayments.errorAlreadyDecided"),
    not_found: t("Platform.planPayments.errorNotFound"),
    forbidden: t("Platform.planPayments.errorForbidden"),
    failed: t("Platform.planPayments.errorFailed"),
  };

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      setRows(await loadPending());
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (inv: PendingPlanInvoice, action: RowAction) => {
    setBusyId(inv.id);
    setNotice(null);
    const result = await decide(inv.id, action);
    setBusyId(null);
    setAsking(null);
    const store = inv.store_name ?? inv.stores?.slug ?? inv.store_id;
    if (result.ok) {
      const text =
        action === "confirm"
          ? t("Platform.planPayments.confirmedNotice")
              .replace("{store}", store)
              .replace("{from}", day(result.invoice.period_start, locale))
              .replace("{to}", day(result.invoice.period_end, locale))
          : t("Platform.planPayments.rejectedNotice").replace("{store}", store);
      setNotice({ tone: "ok", text });
    } else {
      setNotice({ tone: "error", text: errorText[result.error] });
    }
    // Reload either way: after a 409 someone else already decided, so the row has moved on.
    await refresh();
  };

  const th = "px-4 py-2 text-left font-medium text-muted-foreground";
  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{t("Platform.planPayments.title")}</h1>
          <p className="text-sm text-muted-foreground mt-1">{t("Platform.planPayments.intro")}</p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className={cn(BTN, "border border-border hover:bg-muted")}
        >
          {t("Platform.planPayments.reload")}
        </button>
      </div>

      {notice && (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={cn("text-sm", notice.tone === "error" ? "text-destructive" : "text-green-700")}
        >
          {notice.text}
        </div>
      )}

      {loading && <p className="text-muted-foreground text-sm">{t("Platform.planPayments.loading")}</p>}
      {!loading && loadFailed && (
        <p role="alert" className="text-destructive text-sm">
          {t("Platform.planPayments.loadFailed")}
        </p>
      )}
      {!loading && !loadFailed && rows.length === 0 && (
        <p className="text-muted-foreground text-sm">{t("Platform.planPayments.empty")}</p>
      )}

      {!loading && !loadFailed && rows.length > 0 && (
        <div className="border border-border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className={th}>{t("Platform.planPayments.store")}</th>
                <th className={th}>{t("Platform.planPayments.plan")}</th>
                <th className={cn(th, "text-right")}>{t("Platform.planPayments.amount")}</th>
                <th className={th}>{t("Platform.planPayments.state")}</th>
                <th className={th}>{t("Platform.planPayments.since")}</th>
                <th className={th}>{t("Platform.planPayments.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((inv) => (
                <PlanPaymentRow
                  key={inv.id}
                  inv={inv}
                  asking={asking?.id === inv.id ? asking.action : null}
                  busy={busyId === inv.id}
                  locked={busyId !== null}
                  onAsk={(action) => setAsking(action ? { id: inv.id, action } : null)}
                  onRun={(action) => void run(inv, action)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
