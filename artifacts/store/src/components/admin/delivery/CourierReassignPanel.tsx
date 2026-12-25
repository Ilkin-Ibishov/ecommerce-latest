import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useCourierReassign, type MovableOrder } from "./useCourierReassign";
import { orderLabel } from "@workspace/common";

/**
 * #498 (AU-04, FR-24): when a courier cannot come, their ready orders move to another courier, or to the owner or a
 * seller carrying them, in one step. Orders on their way are listed too; only the owner moves them, with a reason.
 */
export function CourierReassignPanel() {
  const { t } = useI18n();
  const { can, userId } = useAdminRole();
  // #541 (§4.3): orders already on their way move only with orders.cancel.
  const movesOnTheWay = can("orders.cancel");
  const { couriers, selfEnabled, orders, busy, error, loadOrders, move } = useCourierReassign();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState("");
  const [moved, setMoved] = useState<number | null>(null);
  const name = (id: string) => couriers.find((c) => c.id === id)?.name ?? couriers.find((c) => c.id === id)?.phone ?? id.slice(0, 8);

  const pickFrom = (id: string) => {
    setFrom(id);
    setTo("");
    setMoved(null);
    // The ready orders are ticked; an order on its way is the owner's to add.
    void loadOrders(id).then((list) => setPicked(readyIds(list)));
  };
  const readyIds = (list: MovableOrder[]) => new Set(list.filter((o) => o.status === "ready_for_dispatch").map((o) => o.id));
  const chosen = (orders ?? []).filter((o) => picked.has(o.id));
  const anyShipped = chosen.some((o) => o.status === "shipped");
  const toggle = (o: MovableOrder) => {
    const next = new Set(picked);
    if (next.has(o.id)) next.delete(o.id); else next.add(o.id);
    setPicked(next);
  };
  const ready = !!from && !!to && chosen.length > 0 && (!anyShipped || reason.trim() !== "");

  return (
    <section aria-labelledby="courier-reassign" className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6">
      <h2 id="courier-reassign" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Delivery.reassignTitle")}</h2>
      <p className="text-sm text-muted-foreground">{t(selfEnabled ? "Admin.Delivery.reassignHint" : "Admin.Delivery.reassignHintCourier")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("Admin.Delivery.reassignFrom")}>
          <NativeSelect value={from} disabled={busy} onChange={(e) => pickFrom(e.target.value)}>
            <option value="">—</option>
            {couriers.map((c) => <option key={c.id} value={c.id}>{c.name ?? c.phone ?? c.id.slice(0, 8)}</option>)}
          </NativeSelect>
        </Field>
        <Field label={t("Admin.Delivery.reassignTo")}>
          <NativeSelect value={to} disabled={busy || !from} onChange={(e) => setTo(e.target.value)}>
            <option value="">—</option>
            {couriers.filter((c) => c.id !== from).map((c) => <option key={c.id} value={c.id}>{c.name ?? c.phone ?? c.id.slice(0, 8)}</option>)}
            {selfEnabled && userId && userId !== from && <option value={userId}>{t("Admin.Delivery.selfDeliver")}</option>}
          </NativeSelect>
        </Field>
      </div>

      {from && orders && orders.length === 0 && <p className="text-sm text-muted-foreground">{t("Admin.Delivery.reassignNone")}</p>}
      {from && orders && orders.length > 0 && (
        <ul className="divide-y divide-border rounded-[10px] border border-border text-sm">
          {orders.map((o) => {
            const locked = o.status === "shipped" && !movesOnTheWay;
            const checked = picked.has(o.id);
            return (
              <li key={o.id} className="flex items-start gap-3 px-3 py-2">
                <input type="checkbox" className="mt-1" checked={checked} disabled={busy || locked} onChange={() => toggle(o)}
                  aria-label={`${orderLabel(o)} ${o.customer_name}`} />
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-ink">{orderLabel(o)} · {o.customer_name}</span>
                  <span className="block text-muted-foreground">{[o.city, o.delivery_address].filter(Boolean).join(", ")}</span>
                  {o.status === "shipped" && (
                    <span className="block text-xs text-warning">{t(movesOnTheWay ? "Admin.Delivery.reassignOnTheWay" : "Admin.Delivery.reassignOnTheWayOwner")}</span>
                  )}
                </span>
                <span className="tabular text-ink">{o.total_azn.toFixed(2)}</span>
              </li>
            );
          })}
        </ul>
      )}

      {anyShipped && (
        <Field label={t("Admin.Delivery.reassignReason")} required>
          <Input value={reason} maxLength={500} disabled={busy} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
      <Button type="button" disabled={busy || !ready} onClick={() => void move(from, {
        to_user_id: to,
        order_ids: chosen.map((o) => o.id),
        ...(anyShipped ? { reason: reason.trim() } : {}),
      }).then((n) => {
        if (n === null) return;
        setMoved(n);
        setReason("");
        void loadOrders(from).then((list) => setPicked(readyIds(list)));
      })}>
        {t("Admin.Delivery.reassignSubmit").replace("{count}", String(chosen.length))}
      </Button>
      {moved !== null && (
        <Notice tone="success">{t("Admin.Delivery.reassignDone").replace("{count}", String(moved)).replace("{name}", to === userId ? t("Admin.Delivery.selfDeliver") : name(to))}</Notice>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
    </section>
  );
}
