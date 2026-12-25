import { useRef, useState } from "react";
import { Crosshair, ExternalLink, MapPin, MessageCircle, Navigation, Phone } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { whatsappLink } from "@/components/admin/cash/cash-api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { CourierMapDialog, openMapDialog } from "./CourierMapDialog";
import { DeliveryAttemptForm } from "../order-detail/DeliveryAttemptForm";

import { Badge } from "@/components/ui/badge";
import { formatAddressDetails } from "@/lib/address-details";
import { formatDeliveryDay, orderTimeText, type OrderSchedule } from "@/lib/delivery-time";
import { directionsUrl, type MapPoint } from "@/lib/maps/map-links";
import { orderLabel } from "@workspace/common";
export interface CourierOrder extends OrderSchedule {
  id: string;
  /** #715: the store's running order number, shown as "#1001". */
  order_number?: number | null;
  status: string;
  customer_name: string;
  customer_phone: string | null;
  delivery_address: string;
  /** #500: null once the delivery has finished, or when the order has no details. */
  address_details?: Partial<Record<"building" | "entrance" | "floor" | "apartment" | "landmark", string | null>> | null;
  /** #503: the customer's map pin; null once the delivery has finished, or without a pin. */
  location?: MapPoint | null;
  /** #504: when staff last changed the address. */
  address_changed_at?: string | null;
  city: string | null;
  delivery_method_name: string | null;
  /** #496: the new day after a failed attempt; it replaces the promised one. */
  next_delivery_date?: string | null;
  notes: string | null;
  courier_note: string | null;
  total: number;
  to_collect: number;
  /** #287: a gift's recipient while the delivery is open; customer_name and customer_phone stay the sender's. */
  gift?: { recipient_name: string; recipient_phone: string; call_first: string; hide_prices: boolean; payer: string } | null;
  items: { id: string; title: string; quantity: number }[];
}

type Act = (id: string, path: string, init: RequestInit) => Promise<string | null>;

/** One open delivery on the courier's screen. Delivered and refused ask once before they are saved. */
export function CourierDeliveryCard({ order, statusLabel, act }: { order: CourierOrder; statusLabel: (s: string) => string; act: Act }) {
  const { t, locale } = useI18n();
  const when = order.next_delivery_date ? formatDeliveryDay(order.next_delivery_date, locale) : orderTimeText(order, locale, t);
  const mapDialogRef = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState(order.courier_note ?? "");
  const [noteSaved, setNoteSaved] = useState(false);
  // #496: "Not delivered" opens the reason form.
  const [failing, setFailing] = useState(false);
  const address = [order.city, order.delivery_address].filter(Boolean).join(", ");
  const details = formatAddressDetails(order.address_details, t);
  const telHref = order.customer_phone ? `tel:${order.customer_phone.replace(/\s+/g, "")}` : null;
  const waHref = whatsappLink(order.customer_phone);
  const point = order.location ?? null;
  // #504: "Pin is wrong" saves where the courier stands as the corrected pin.
  const fixPin = () => {
    if (!navigator.geolocation) { setError(t("Admin.Delivery.pinLocationDenied")); return; }
    if (!window.confirm(t("Admin.Delivery.pinWrongConfirm"))) return;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => void run("pin", { method: "POST", body: JSON.stringify({ lat: coords.latitude, lng: coords.longitude }) }),
      () => setError(t("Admin.Delivery.pinLocationDenied")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  const run = async (path: string, init: RequestInit) => {
    setBusy(true);
    setError(null);
    setNoteSaved(false);
    const err = await act(order.id, path, init);
    setBusy(false);
    if (err) setError(err);
    return err === null;
  };
  const status = (next: string, confirmKey?: string) => {
    if (confirmKey && !window.confirm(t(confirmKey).replace("{amount}", order.to_collect.toFixed(2)))) return;
    void run("status", { method: "POST", body: JSON.stringify({ status: next }) });
  };

  return (
    <article className="d-rise space-y-4 rounded-2xl border border-border bg-card p-4" aria-label={orderLabel(order)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-semibold text-ink">{order.customer_name}</p>
          {order.gift && (
            <div className="mt-2 space-y-1 rounded-xl bg-primary/5 px-3 py-2 text-sm">
              <p className="font-semibold text-primary">{t("Admin.GiftOrders.badge")} · {order.gift.recipient_name}</p>
              <p className="text-ink">
                {t(order.gift.call_first === "recipient" ? "Admin.GiftOrders.courierFirstRecipient" : "Admin.GiftOrders.courierFirstSender")}
              </p>
              {order.gift.hide_prices && <p className="font-medium text-warning">{t("Admin.GiftOrders.courierSurprise")}</p>}
              <a href={`tel:${order.gift.recipient_phone.replace(/\s+/g, "")}`}
                className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-ink underline underline-offset-4">
                <Phone size={14} aria-hidden="true" /> {t("Admin.GiftOrders.courierCallRecipient")} · {order.gift.recipient_phone}
              </a>
            </div>
          )}
          {address && (
            <button
              type="button"
              onClick={() => openMapDialog(mapDialogRef.current)}
              aria-label={`${t("Admin.Delivery.openInMaps")}: ${address}`}
              className="mt-1 inline-flex min-h-9 items-start gap-1.5 rounded-lg py-1 text-left text-sm font-medium text-ink underline decoration-border underline-offset-4 transition-colors hover:decoration-ink"
            >
              <MapPin size={15} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>{address}</span>
              <ExternalLink size={13} className="mt-1 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          )}
          {details && <p className="mt-1 text-sm text-ink">{details}</p>}
          {when && <p className="mt-1 text-sm text-ink"><span className="text-muted-foreground">{t("DeliveryTime.when")}:</span> {when}</p>}
          {order.address_changed_at && <p className="mt-1 text-sm font-medium text-warning">{t("Admin.Delivery.addressChanged")}</p>}
        </div>
        <Badge variant={order.status === "shipped" ? "warning" : "neutral"} className="shrink-0">{statusLabel(order.status)}</Badge>
      </div>
      {(telHref || waHref || address) && (
        <div className="flex flex-wrap gap-2">
          {address && (
            <button
              type="button"
              onClick={fixPin}
              disabled={busy}
              className="d-press inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-[10px] border border-input px-4 text-sm font-semibold text-ink hover:bg-muted sm:flex-none"
            >
              <Crosshair size={15} aria-hidden="true" /> {t("Admin.Delivery.pinWrong")}
            </button>
          )}
          {address && (
            <a
              href={directionsUrl(address, point)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${t("Admin.Delivery.directions")} — ${address}`}
              className="d-press inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-[10px] border border-input px-4 text-sm font-semibold text-ink hover:bg-muted sm:flex-none"
            >
              <Navigation size={15} aria-hidden="true" /> {t("Admin.Delivery.directions")}
            </a>
          )}
          {telHref && (
            <a
              href={telHref}
              aria-label={`${t("Admin.Delivery.callCustomer")} — ${order.customer_name}`}
              className="d-press inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-[10px] border border-input px-4 text-sm font-semibold text-ink hover:bg-muted sm:flex-none"
            >
              <Phone size={15} aria-hidden="true" /> {t("Admin.Delivery.callCustomer")}
            </a>
          )}
          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${t("Admin.Delivery.whatsappCustomer")} — ${order.customer_name}`}
              className="d-press inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-[10px] border border-input px-4 text-sm font-semibold text-ink hover:bg-muted sm:flex-none"
            >
              <MessageCircle size={15} aria-hidden="true" /> {t("Admin.Delivery.whatsappCustomer")}
            </a>
          )}
        </div>
      )}
      {address && <CourierMapDialog address={address} point={point} dialogRef={mapDialogRef} />}
      <ul className="divide-y divide-border rounded-[10px] bg-muted px-3 text-sm text-ink">
        {order.items.map((i) => <li key={i.id} className="py-2">{i.title} <span className="tabular text-muted-foreground">× {i.quantity}</span></li>)}
      </ul>
      {order.notes && <p className="text-sm"><span className="text-muted-foreground">{t("Admin.Delivery.customerNote")}</span> {order.notes}</p>}
      <p className="tabular text-xl font-semibold tracking-[-0.02em] text-ink">{t("Admin.Delivery.toCollect").replace("{amount}", order.to_collect.toFixed(2))}</p>

      <div className="grid gap-2 sm:flex sm:flex-wrap">
        {order.status === "ready_for_dispatch" && (
          <Button type="button" variant="accent" size="md" className="rounded-[10px]" disabled={busy} onClick={() => status("shipped")}>{t("Admin.Delivery.startDelivery")}</Button>
        )}
        {order.status === "shipped" && (<>
          <Button type="button" variant="accent" size="md" className="rounded-[10px]" disabled={busy} onClick={() => status("delivered", "Admin.Delivery.confirmDelivered")}>{t("Admin.Delivery.markDelivered")}</Button>
          <Button type="button" variant="outline" size="md" className="rounded-[10px]" disabled={busy} onClick={() => status("refused_at_delivery", "Admin.Delivery.confirmRefused")}>{t("Admin.Delivery.markRefused")}</Button>
          <Button type="button" variant="outline" size="md" className="rounded-[10px]" disabled={busy || failing} onClick={() => setFailing(true)}>{t("Admin.Delivery.notDelivered")}</Button>
        </>)}
      </div>
      {failing && order.status === "shipped" && (
        <DeliveryAttemptForm idPrefix={`courier-attempt-${order.id}`} busy={busy} onClose={() => setFailing(false)}
          onSubmit={(body) => void run("attempts", { method: "POST", body: JSON.stringify(body) }).then((ok) => ok && setFailing(false))} />
      )}

      <form
        className="space-y-2 border-t border-border pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run("note", { method: "PATCH", body: JSON.stringify({ note }) }).then((ok) => ok && setNoteSaved(true));
        }}
      >
        <label htmlFor={`note-${order.id}`} className="block text-sm font-medium text-ink">{t("Admin.Delivery.courierNoteLabel")}</label>
        <Textarea id={`note-${order.id}`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Admin.Delivery.courierNotePlaceholder")} />
        <Button type="submit" variant="outline" className="min-h-11 rounded-[10px]" disabled={busy || note === (order.courier_note ?? "")}>{t("Admin.Delivery.saveNote")}</Button>
      </form>
      {noteSaved && <Notice tone="success">{t("Admin.Delivery.noteSaved")}</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
    </article>
  );
}
