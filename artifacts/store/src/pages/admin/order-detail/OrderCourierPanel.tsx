import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { orderTimeText, type OrderSchedule } from "@/lib/delivery-time";
import { deskErrorText } from "./constants";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { OrderHandoffForm } from "./OrderHandoffForm";
import { RefusedLinesInput } from "./RefusedLinesInput";

interface Courier {
  id: string;
  name: string | null;
  phone: string | null;
  open_orders: number;
}

interface CourierOrder extends OrderSchedule {
  id: string;
  status: string;
  city?: string | null;
  delivery_method_name?: string | null;
  is_pickup?: boolean | null;
  delivery_kind?: string | null;
  courier_id?: string | null;
  carrier_user_id?: string | null;
  courier_note?: string | null;
  carrier_name?: string | null;
  tracking_ref?: string | null;
  stock_taken_at_placement?: boolean | null;
  order_items?: { id: string; quantity: number; product_title_snapshot?: string | null; sku_snapshot?: string | null }[];
}

// A pickup order moves by the seller's hand: ready, then handed over (#493: no "being collected" step any more). At the
// hand-over the seller says how the customer paid; cash counts into the cash box (S7, #346). An order moved to shipped
// before #493 is still handed over from there.
const PICKUP_HANDOVER = [
  { status: "delivered", labelKey: "Admin.Delivery.pickupPaidCash", method: "cash" as const },
  { status: "delivered", labelKey: "Admin.Delivery.pickupPaidCard", method: "card" as const },
];
const PICKUP_NEXT: Record<string, { status: string; labelKey: string; method?: "cash" | "card" }[]> = {
  phone_verified: [{ status: "ready_for_dispatch", labelKey: "Admin.Delivery.pickupReady" }],
  preparing: [{ status: "ready_for_dispatch", labelKey: "Admin.Delivery.pickupReady" }],
  ready_for_dispatch: PICKUP_HANDOVER,
  shipped: PICKUP_HANDOVER,
};
const ASSIGNABLE = new Set(["phone_verified", "preparing", "ready_for_dispatch", "delivery_failed"]);
// #711: choosing a carrier for a confirmed order also moves it to ready_for_dispatch (assign_order_carrier).
const MAKES_READY = new Set(["phone_verified", "preparing"]);
// #711: the order edit panel sets the city and method while the order is still in these statuses (OrderEditPanel).
const METHOD_EDITABLE = new Set(["pending", "phone_verified"]);
// #494: a service or the post carries these, never a person.
const SERVICE_KINDS = new Set(["external", "post"]);

/**
 * S10: the order's city and delivery method, and who delivers it. A seller or the owner picks a courier once the
 * phone check is done (the order becomes ready_for_dispatch) and may change the courier until it leaves.
 */
export function OrderCourierPanel({ order, onChanged }: { order: CourierOrder; onChanged: () => void }) {
  const { t, locale } = useI18n();
  const [couriers, setCouriers] = useState<Courier[] | null>(null);
  const [choice, setChoice] = useState(order.carrier_user_id ?? order.courier_id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { userId } = useAdminRole();
  const [selfEnabled, setSelfEnabled] = useState(false);
  // #494 review: lines the customer refused when the owner or a seller hands the order over.
  const [refused, setRefused] = useState<Record<string, string>>({});
  const canAssign = !order.is_pickup && !SERVICE_KINDS.has(order.delivery_kind ?? "") && ASSIGNABLE.has(order.status);
  const pickupSteps = order.is_pickup ? PICKUP_NEXT[order.status] : undefined;
  // #494: an order the owner or a seller carries (a carrier, no courier) goes out and is handed over from here.
  const selfCarried = !order.is_pickup && !!order.carrier_user_id && !order.courier_id;

  useEffect(() => setChoice(order.carrier_user_id ?? order.courier_id ?? ""), [order.carrier_user_id, order.courier_id]);
  useEffect(() => {
    if (order.is_pickup || !order.delivery_method_name) return;
    adminJson<Courier[]>(apiUrl("/admin/couriers")).then(setCouriers).catch(() => setCouriers([]));
    Promise.resolve()
      .then(() => adminJson<{ enabled: boolean }>(apiUrl("/admin/self-delivery")))
      .then((r) => setSelfEnabled(r?.enabled === true))
      .catch(() => setSelfEnabled(false));
  }, [order.is_pickup, order.delivery_method_name]);

  if (!order.delivery_method_name) {
    // #711: an open delivery order with no method (placed before methods existed) says why it has no courier choice.
    if (order.is_pickup || !(ASSIGNABLE.has(order.status) || order.status === "pending")) return null;
    const pickHere = METHOD_EDITABLE.has(order.status) && !order.stock_taken_at_placement;
    return (
      <section aria-labelledby="order-courier" className="space-y-3 rounded-2xl border border-border bg-card p-4 md:p-6 no-print">
        <h2 id="order-courier" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Delivery.panelTitle")}</h2>
        <Notice tone="info">{t(pickHere ? "Admin.Delivery.noMethodPickHere" : "Admin.Delivery.noMethodOld")}</Notice>
      </section>
    );
  }
  const current = couriers?.find((c) => c.id === order.courier_id);

  const send = async (path: string, init: RequestInit) => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(path), init);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(deskErrorText(t, body));
        return;
      }
      onChanged();
    } catch {
      setError(t("Admin.Common.networkError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="order-courier" className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6">
      <h2 id="order-courier" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Delivery.panelTitle")}</h2>
      <dl className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
        <div><dt className="text-muted-foreground">{t("Admin.Delivery.city")}</dt><dd>{order.city ?? "—"}</dd></div>
        <div><dt className="text-muted-foreground">{t("Admin.Delivery.method")}</dt><dd>{order.delivery_method_name}</dd></div>
        <div><dt className="text-muted-foreground">{t("DeliveryTime.when")}</dt><dd>{orderTimeText(order, locale, t) ?? "—"}</dd></div>
        {!order.is_pickup && (
          <div>
            <dt className="text-muted-foreground">{t("Admin.Delivery.courier")}</dt>
            <dd>
              {order.courier_id
                ? (current?.name ?? current?.phone ?? t("Admin.Delivery.courierAssigned"))
                : selfCarried
                  ? t(order.carrier_user_id === userId ? "Admin.Delivery.carrierYou" : "Admin.Delivery.carrierStaff")
                  : "—"}
            </dd>
          </div>
        )}
      </dl>
      {order.courier_note && (
        <p className="text-sm"><span className="text-muted-foreground">{t("Admin.Delivery.courierNote")}</span> {order.courier_note}</p>
      )}
      {order.is_pickup && <p className="text-xs text-muted-foreground">{t("Admin.Delivery.pickupNoCourier")}</p>}

      {canAssign && couriers !== null && couriers.length === 0 && !selfEnabled && <Notice tone="info">{t("Admin.Delivery.noCouriers")}</Notice>}
      {canAssign && couriers !== null && (couriers.length > 0 || (selfEnabled && !!userId)) && (
        <form
          className="flex flex-wrap items-end gap-3 no-print"
          onSubmit={(e) => {
            e.preventDefault();
            if (!choice || choice === order.carrier_user_id) return;
            void send(`/admin/orders/${order.id}/carrier`, { method: "POST", body: JSON.stringify({ carrier_id: choice }) });
          }}
        >
          <Field label={t("Admin.Delivery.chooseCourier")} className="min-w-56 flex-1">
            <NativeSelect value={choice} onChange={(e) => setChoice(e.target.value)} disabled={busy}>
              <option value="">{t("Admin.Delivery.chooseCourierPlaceholder")}</option>
              {couriers.map((c) => (
                <option key={c.id} value={c.id}>
                  {`${c.name ?? c.phone ?? c.id.slice(0, 8)} · ${t("Admin.Delivery.openOrders").replace("{count}", String(c.open_orders))}`}
                </option>
              ))}
              {selfEnabled && userId && <option value={userId}>{t("Admin.Delivery.selfDeliver")}</option>}
            </NativeSelect>
          </Field>
          <Button type="submit" disabled={busy || !choice || choice === order.carrier_user_id}>
            {order.carrier_user_id ? t("Admin.Delivery.reassign") : t("Admin.Delivery.assign")}
          </Button>
          {MAKES_READY.has(order.status) && (
            <p className="w-full text-xs text-muted-foreground">{t("Admin.Delivery.assignMakesReady")}</p>
          )}
        </form>
      )}
      {SERVICE_KINDS.has(order.delivery_kind ?? "") && (
        <OrderHandoffForm order={order} busy={busy}
          onSubmit={(body) => void send(`/admin/orders/${order.id}/handoff`, { method: "POST", body: JSON.stringify(body) })} />
      )}
      {pickupSteps && (
        <div className="flex flex-wrap gap-2 no-print">
          {pickupSteps.map((step) => (
            <Button
              key={step.labelKey}
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void send(`/admin/orders/${order.id}/status`, {
                method: "PATCH",
                body: JSON.stringify(step.method ? { status: step.status, pickup_payment_method: step.method } : { status: step.status }),
              })}
            >
              {t(step.labelKey)}
            </Button>
          ))}
        </div>
      )}
      {selfCarried && order.status === "ready_for_dispatch" && (
        <div className="no-print">
          <Button type="button" variant="secondary" disabled={busy}
            onClick={() => void send(`/admin/orders/${order.id}/status`, { method: "PATCH", body: JSON.stringify({ status: "shipped" }) })}>
            {t("Admin.Delivery.selfOnTheWay")}
          </Button>
        </div>
      )}
      {selfCarried && order.status === "shipped" && (<>
        <RefusedLinesInput items={order.order_items ?? []} refused={refused} setRefused={setRefused} disabled={busy} />
        <div className="flex flex-wrap gap-2 no-print">
          {(["cash", "card"] as const).map((method) => (
            <Button key={method} type="button" variant="secondary" disabled={busy}
              onClick={() => {
                const refused_lines = Object.entries(refused)
                  .map(([item_id, q]) => ({ item_id, quantity: Number(q) }))
                  .filter((l) => Number.isInteger(l.quantity) && l.quantity > 0);
                void send(`/admin/orders/${order.id}/self-delivered`, {
                  method: "POST",
                  body: JSON.stringify(refused_lines.length > 0 ? { method, refused_lines } : { method }),
                });
              }}>
              {t(method === "cash" ? "Admin.Delivery.selfPaidCash" : "Admin.Delivery.selfPaidCard")}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t("Admin.Delivery.selfPaidHint")}</p>
      </>)}
      {order.is_pickup && (order.status === "ready_for_dispatch" || order.status === "shipped") && (
        <p className="text-xs text-muted-foreground">{t("Admin.Delivery.pickupPaidHint")}</p>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
    </section>
  );
}
