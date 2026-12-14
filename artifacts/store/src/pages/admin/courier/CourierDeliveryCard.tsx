import { useState } from "react";
import { MapPin, Phone } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";

export interface CourierOrder {
  id: string;
  status: string;
  customer_name: string;
  customer_phone: string | null;
  delivery_address: string;
  city: string | null;
  delivery_method_name: string | null;
  notes: string | null;
  courier_note: string | null;
  total: number;
  to_collect: number;
  items: { id: string; title: string; quantity: number }[];
}

type Act = (id: string, path: string, init: RequestInit) => Promise<string | null>;

/** One open delivery on the courier's screen. Delivered and refused ask once before they are saved. */
export function CourierDeliveryCard({ order, statusLabel, act }: { order: CourierOrder; statusLabel: (s: string) => string; act: Act }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState(order.courier_note ?? "");
  const [noteSaved, setNoteSaved] = useState(false);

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
    <article className="space-y-3 rounded-xl border border-border bg-card p-4" aria-label={`#${order.id.slice(0, 8).toUpperCase()}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{order.customer_name}</p>
          <p className="flex items-start gap-1 text-sm text-muted-foreground">
            <MapPin size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{[order.city, order.delivery_address].filter(Boolean).join(", ")}</span>
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs">{statusLabel(order.status)}</span>
      </div>
      {order.customer_phone && (
        <a href={`tel:${order.customer_phone}`} className="inline-flex items-center gap-2 text-sm font-medium text-primary underline-offset-2 hover:underline">
          <Phone size={14} aria-hidden="true" /> {order.customer_phone}
        </a>
      )}
      <ul className="text-sm">
        {order.items.map((i) => <li key={i.id}>{i.title} × {i.quantity}</li>)}
      </ul>
      {order.notes && <p className="text-sm"><span className="text-muted-foreground">{t("Admin.Delivery.customerNote")}</span> {order.notes}</p>}
      <p className="text-base font-bold">{t("Admin.Delivery.toCollect").replace("{amount}", order.to_collect.toFixed(2))}</p>

      <div className="flex flex-wrap gap-2">
        {order.status === "courier_assigned" && (
          <Button type="button" disabled={busy} onClick={() => status("shipped")}>{t("Admin.Delivery.startDelivery")}</Button>
        )}
        {order.status === "shipped" && (<>
          <Button type="button" disabled={busy} onClick={() => status("delivered", "Admin.Delivery.confirmDelivered")}>{t("Admin.Delivery.markDelivered")}</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => status("refused_at_delivery", "Admin.Delivery.confirmRefused")}>{t("Admin.Delivery.markRefused")}</Button>
        </>)}
      </div>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run("note", { method: "PATCH", body: JSON.stringify({ note }) }).then((ok) => ok && setNoteSaved(true));
        }}
      >
        <label htmlFor={`note-${order.id}`} className="block text-sm font-medium">{t("Admin.Delivery.courierNoteLabel")}</label>
        <Textarea id={`note-${order.id}`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Admin.Delivery.courierNotePlaceholder")} />
        <Button type="submit" variant="outline" size="sm" disabled={busy || note === (order.courier_note ?? "")}>{t("Admin.Delivery.saveNote")}</Button>
      </form>
      {noteSaved && <Notice tone="success">{t("Admin.Delivery.noteSaved")}</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
    </article>
  );
}
