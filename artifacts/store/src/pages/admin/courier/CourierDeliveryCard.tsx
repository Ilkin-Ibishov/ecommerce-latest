import { cn } from "@/lib/utils";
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
    <article className="d-rise space-y-4 rounded-2xl border border-border bg-card p-4" aria-label={`#${order.id.slice(0, 8).toUpperCase()}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-semibold text-ink">{order.customer_name}</p>
          <p className="mt-0.5 flex items-start gap-1 text-sm text-text-2">
            <MapPin size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{[order.city, order.delivery_address].filter(Boolean).join(", ")}</span>
          </p>
        </div>
        <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold", order.status === "shipped" ? "bg-warning/10 text-warning" : "bg-muted text-text-2")}>{statusLabel(order.status)}</span>
      </div>
      {order.customer_phone && (
        <a href={`tel:${order.customer_phone}`} className="d-press inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-input px-4 text-sm font-semibold text-ink hover:bg-muted">
          <Phone size={14} aria-hidden="true" /> {order.customer_phone}
        </a>
      )}
      <ul className="divide-y divide-border rounded-[10px] bg-muted px-3 text-sm text-ink">
        {order.items.map((i) => <li key={i.id} className="py-2">{i.title} <span className="tabular text-muted-foreground">× {i.quantity}</span></li>)}
      </ul>
      {order.notes && <p className="text-sm"><span className="text-muted-foreground">{t("Admin.Delivery.customerNote")}</span> {order.notes}</p>}
      <p className="tabular text-xl font-semibold tracking-[-0.02em] text-ink">{t("Admin.Delivery.toCollect").replace("{amount}", order.to_collect.toFixed(2))}</p>

      <div className="grid gap-2 sm:flex sm:flex-wrap">
        {order.status === "courier_assigned" && (
          <Button type="button" variant="accent" size="md" className="rounded-[10px]" disabled={busy} onClick={() => status("shipped")}>{t("Admin.Delivery.startDelivery")}</Button>
        )}
        {order.status === "shipped" && (<>
          <Button type="button" variant="accent" size="md" className="rounded-[10px]" disabled={busy} onClick={() => status("delivered", "Admin.Delivery.confirmDelivered")}>{t("Admin.Delivery.markDelivered")}</Button>
          <Button type="button" variant="outline" size="md" className="rounded-[10px]" disabled={busy} onClick={() => status("refused_at_delivery", "Admin.Delivery.confirmRefused")}>{t("Admin.Delivery.markRefused")}</Button>
        </>)}
      </div>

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
