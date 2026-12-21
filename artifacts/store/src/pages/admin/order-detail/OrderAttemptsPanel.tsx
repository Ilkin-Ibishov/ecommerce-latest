import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { formatDateTime } from "@/lib/format-date";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { DeliveryAttemptForm } from "./DeliveryAttemptForm";
import { nextDateBounds } from "./attempt-dates";
import { useDeliveryAttempts } from "./useDeliveryAttempts";

const SHOWN = new Set(["shipped", "delivery_failed", "ready_for_dispatch", "cancelled"]);

/**
 * #496 (FR-05, FR-06, BR-15, Q-11): the failed attempts of a delivery. While the order is on its way a seller records
 * why it was not delivered; once failed a seller sends it out again (after the store's limit only the owner), and the
 * owner may cancel it, saying who caused it, which decides what goes back to the customer.
 */
export function OrderAttemptsPanel({ order, onChanged }: {
  order: { id: string; status: string; is_pickup?: boolean | null };
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const { can } = useAdminRole();
  // #541 (§4.3): attempts and redelivery need orders.manage; past the attempt limit and the failed-order cancel
  // need orders.cancel; the kept fee and refund are money (money.view, as GET …/attempts strips them).
  const manages = can("orders.manage");
  const overrides = can("orders.cancel");
  const enabled = !order.is_pickup && SHOWN.has(order.status);
  const { data, loadFailed, reload, busy, error, post } = useDeliveryAttempts(order.id, order.status, enabled, onChanged);
  const [recording, setRecording] = useState(false);
  const [nextDate, setNextDate] = useState("");
  const [fault, setFault] = useState<"customer" | "shop" | "">("");
  const [reason, setReason] = useState("");
  const { min, max } = nextDateBounds();

  if (!enabled) return null;
  if (!data) {
    // The failed-order steps live only here, so a list that does not load says so instead of hiding them.
    if (!loadFailed) return null;
    return (
      <section aria-labelledby="order-attempts" className="space-y-3 rounded-2xl border border-border bg-card p-4 md:p-6">
        <h2 id="order-attempts" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Delivery.attemptsTitle")}</h2>
        <Notice tone="danger" action={<Button type="button" variant="outline" onClick={() => void reload()}>{t("Admin.Common.retry")}</Button>}>
          {t("Admin.Common.error")}
        </Notice>
      </section>
    );
  }
  const attempts = data.attempts;
  if (attempts.length === 0 && order.status !== "shipped") return null;
  const limitReached = attempts.length >= data.max_attempts;
  const cancel = data.failed_cancel;
  const money = (n: number | undefined) => (n ?? 0).toFixed(2);

  return (
    <section aria-labelledby="order-attempts" className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="order-attempts" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Delivery.attemptsTitle")}</h2>
        {attempts.length > 0 && (
          <span className="tabular text-sm text-muted-foreground">
            {t("Admin.Delivery.attemptsCount").replace("{count}", String(attempts.length)).replace("{max}", String(data.max_attempts))}
          </span>
        )}
      </div>
      {attempts.length > 0 && (
        <ol className="space-y-2 text-sm">
          {attempts.map((a) => (
            <li key={a.attempt_no} className="rounded-[10px] bg-muted px-3 py-2">
              <p className="font-medium text-ink">
                {t("Admin.Delivery.attemptLine").replace("{no}", String(a.attempt_no)).replace("{reason}", t(`Admin.Delivery.reason_${a.reason}`))}
                <span className="tabular ml-2 font-normal text-muted-foreground">{formatDateTime(a.created_at)}</span>
              </p>
              {a.note && <p className="text-ink">{a.note}</p>}
              {a.next_delivery_date && <p className="text-muted-foreground">{t("Admin.Delivery.attemptNextLine").replace("{date}", a.next_delivery_date)}</p>}
            </li>
          ))}
        </ol>
      )}

      {order.status === "shipped" && manages && (recording
        ? <DeliveryAttemptForm idPrefix={`attempt-${order.id}`} busy={busy} onClose={() => setRecording(false)}
            onSubmit={(body) => void post("attempts", body).then((ok) => ok && setRecording(false))} />
        : <Button type="button" variant="outline" className="no-print" disabled={busy} onClick={() => setRecording(true)}>{t("Admin.Delivery.notDelivered")}</Button>)}

      {order.status === "delivery_failed" && manages && (
        <form className="flex flex-wrap items-end gap-3 no-print" onSubmit={(e) => {
          e.preventDefault();
          void post("redeliver", nextDate ? { next_delivery_date: nextDate } : {}).then((ok) => ok && setNextDate(""));
        }}>
          <Field label={t("Admin.Delivery.attemptNextDate")} hint={t("Admin.Delivery.redeliverHint")} className="min-w-48 flex-1">
            <Input type="date" min={min} max={max} value={nextDate} disabled={busy} onChange={(e) => setNextDate(e.target.value)} />
          </Field>
          <Button type="submit" disabled={busy || (limitReached && !overrides)}>{t("Admin.Delivery.redeliver")}</Button>
          {limitReached && !overrides && (
            <p className="basis-full text-sm text-muted-foreground">{t("Admin.Delivery.ownerOnlyAfter").replace("{max}", String(data.max_attempts))}</p>
          )}
        </form>
      )}

      {order.status === "delivery_failed" && overrides && (
        <form className="space-y-3 border-t border-border pt-4 no-print" onSubmit={(e) => {
          e.preventDefault();
          if (!fault || !window.confirm(t("Admin.Delivery.failedCancelConfirm"))) return;
          void post("failed-cancel", { fault, ...(reason.trim() ? { reason: reason.trim() } : {}) });
        }}>
          <h3 className="text-sm font-semibold text-ink">{t("Admin.Delivery.failedCancelTitle")}</h3>
          <fieldset className="flex flex-wrap gap-4 text-sm" disabled={busy}>
            {(["customer", "shop"] as const).map((f) => (
              <label key={f} className="inline-flex min-h-11 items-center gap-2">
                <input type="radio" name={`fault-${order.id}`} value={f} checked={fault === f} onChange={() => setFault(f)} />
                {t(f === "customer" ? "Admin.Delivery.faultCustomer" : "Admin.Delivery.faultShop")}
              </label>
            ))}
          </fieldset>
          <p className="text-xs text-muted-foreground">{t("Admin.Delivery.faultHint")}</p>
          <Field label={t("Admin.Delivery.failedCancelReason")}>
            <Input value={reason} maxLength={500} disabled={busy} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button type="submit" variant="outline" disabled={busy || !fault}>{t("Admin.Delivery.failedCancelSubmit")}</Button>
        </form>
      )}

      {cancel && (
        <Notice tone="info">
          {t("Admin.Delivery.failedCancelled").replace("{fault}", t(cancel.fault === "customer" ? "Admin.Delivery.faultCustomer" : "Admin.Delivery.faultShop"))}
          {can("money.view") && cancel.kept_fee !== undefined && cancel.kept_fee > 0 && <> {t("Admin.Delivery.keptFee").replace("{amount}", money(cancel.kept_fee))}</>}
          {can("money.view") && cancel.refund_due !== undefined && cancel.refund_due > 0 && <> {t("Admin.Delivery.refundDue").replace("{amount}", money(cancel.refund_due))}</>}
        </Notice>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
    </section>
  );
}
