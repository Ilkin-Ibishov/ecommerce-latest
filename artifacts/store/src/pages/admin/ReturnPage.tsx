import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { formatDateTime } from "@/lib/format-date";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { ExchangeBox } from "@/components/admin/returns/ExchangeBox";
import { ReturnRefunds } from "@/components/admin/returns/ReturnRefunds";
import { returnError, returnLineTitle, STATUS_LABEL, type ReturnDetail } from "@/lib/returns";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";
import { orderNo } from "@workspace/common";

// S11 one return (AC 9-10, 14): what came back, why, and how the money went back. A seller's return waits; only the
// owner approves it (stock and money move then) or rejects it with a reason. A recorded return is never edited.
export default function ReturnPage({ id }: { id: string }) {
  const { t } = useI18n();
  const { can } = useAdminRole();
  // #541 (§10.2): approving or rejecting a waiting return needs refunds.approve.
  const [ret, setRet] = useState<ReturnDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRet(await adminJson<ReturnDetail>(apiUrl(`/admin/returns/${id}`)));
    } catch (e) {
      setLoadError(returnError(e, t));
    }
  }, [id, t]);

  useEffect(() => { void load(); }, [load]);

  const decide = async (action: "approve" | "reject") => {
    setBusy(true);
    setError(null);
    try {
      await adminJson(apiUrl(`/admin/returns/${id}/${action}`), {
        method: "POST",
        body: JSON.stringify(action === "reject" ? { reason: reason.trim() } : {}),
      });
      setRejecting(false);
      await load();
    } catch (e) {
      setError(returnError(e, t));
    } finally {
      setBusy(false);
    }
  };

  if (loadError) return <Notice tone="danger">{loadError}</Notice>;
  if (!ret) return <p role="status" className="p-6 text-sm text-muted-foreground">{t("Admin.Common.loading")}</p>;

  return (
    <div className="max-w-3xl space-y-5 md:space-y-6">
      <AdminPageHeader
        back={{ href: "/admin/returns", label: t("Admin.Returns.back") }}
        title={t("Admin.Returns.number").replace("{n}", String(ret.return_number))}
        badge={<Badge variant={ret.status === "posted" ? "success" : ret.status === "needs_owner" ? "warning" : "neutral"} dot={ret.status === "needs_owner"}>{t(STATUS_LABEL[ret.status])}</Badge>}
        subtitle={
          <>
            {ret.source === "counter_sale" ? (
              <Link href={`/admin/counter/receipt/${ret.sale_id}`} className="d-link text-ink">
                {t("Admin.Returns.fromSale").replace("{n}", String(ret.sale_number ?? ""))}
              </Link>
            ) : (
              <Link href={`/admin/orders/${ret.order_id}`} className="d-link text-ink">
                {t("Admin.Returns.fromOrder").replace("{id}", `#${orderNo({ id: ret.order_id ?? "", order_number: ret.order_number })}`)}
              </Link>
            )}
            {" · "}{formatDateTime(ret.created_at)}
          </>
        }
      />

      {ret.lines.length > 0 && (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card text-sm">
          {ret.lines.map((l) => (
            <li key={l.id} className="flex flex-wrap justify-between gap-3 px-4 py-3 md:px-5">
              <span className="text-ink">{returnLineTitle(l)} × {l.quantity} · {t(`Admin.Returns.reason_${l.reason}`)}</span>
              <Money value={l.refund_amount} className="font-semibold text-ink" />
            </li>
          ))}
        </ul>
      )}

      <div className="rounded-2xl bg-muted p-4 md:p-6">
        <p className="mb-3 flex items-baseline justify-between gap-3 font-medium text-text-2">{t("Admin.Returns.refundTotal")} <Money value={ret.refund_total} className="text-2xl font-semibold tracking-[-0.02em] text-ink" /></p>
        {ret.status === "posted" ? (
          <ReturnRefunds refunds={ret.refunds} feeRefund={Number(ret.fee_refund ?? 0)} />
        ) : (
          <p className="text-sm text-muted-foreground">{t(ret.status === "rejected" ? "Admin.Returns.nothingMoved" : "Admin.Returns.movesAtApproval")}</p>
        )}
      </div>
      {ret.exchange_sale_id && (
        <Link href={`/admin/counter/receipt/${ret.exchange_sale_id}`} className="d-link inline-flex min-h-11 items-center text-sm font-medium text-ink">{t("Admin.Returns.exchangedFor")}</Link>
      )}
      {ret.status === "needs_owner" && ret.source === "counter_sale" && ret.exchange_needs && ret.exchange_needs.length > 0 && (
        <ExchangeBox returnId={ret.id} needs={ret.exchange_needs} onDone={() => void load()} />
      )}
      {ret.note && <p className="rounded-[10px] border border-border px-4 py-3 text-sm text-text-2">{t("Admin.Returns.note")}: {ret.note}</p>}
      {ret.reject_reason && <Notice tone="warning">{t("Admin.Returns.rejectedBecause").replace("{reason}", ret.reject_reason)}</Notice>}

      {error && <Notice tone="danger">{error}</Notice>}
      {can("refunds.approve") && ret.status === "needs_owner" && (
        <StickyActionBar inlineFrom="md" className="flex flex-wrap items-end gap-2">
          {!rejecting ? (
            <>
              <Button type="button" variant="accent" size="md" className="flex-1 rounded-[10px] md:flex-none" disabled={busy} onClick={() => void decide("approve")}>{t("Admin.Returns.approve")}</Button>
              <Button type="button" variant="outline" size="md" className="flex-1 rounded-[10px] md:flex-none" disabled={busy} onClick={() => { setRejecting(true); setReason(""); }}>
                {t("Admin.Returns.reject")}
              </Button>
            </>
          ) : (
            <>
              <Field label={t("Admin.Returns.rejectReason")} className="min-w-64 flex-1">
                <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <Button type="button" variant="destructive" disabled={busy || !reason.trim()} onClick={() => void decide("reject")}>
                {t("Admin.Returns.reject")}
              </Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setRejecting(false)}>{t("Admin.Returns.cancel")}</Button>
            </>
          )}
        </StickyActionBar>
      )}
    </div>
  );
}
