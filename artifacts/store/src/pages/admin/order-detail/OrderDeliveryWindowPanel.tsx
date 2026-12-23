import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { formatDateTime } from "@/lib/format-date";
import { DeliveryWindowFields } from "@/components/delivery/DeliveryWindowFields";
import { canEditDeliveryWindow, orderTimeText, type OrderSchedule } from "@/lib/delivery-time";
import { useOrderWindow } from "./useOrderWindow";

type OrderRow = OrderSchedule & { id: string; status: string; is_pickup?: boolean | null; delivery_method_id?: string | null };

/** #614: displays the agreed delivery/pickup window, edit form (reusing DeliveryWindowFields), and who/when history. */
export function OrderDeliveryWindowPanel({
  order,
  canEdit,
  onSaved,
}: {
  order: OrderRow;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const win = useOrderWindow(order, onSaved);
  const editable = canEdit && canEditDeliveryWindow(order);
  const currentText = orderTimeText(order, locale, t);

  return (
    <section aria-labelledby="order-window" className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="order-window" className="text-base font-semibold tracking-[-0.01em] text-ink">
          {t(order.is_pickup ? "DeliveryTime.agreedWindowPickupTitle" : "DeliveryTime.agreedWindowTitle")}
        </h2>
        {editable && !open && (
          <Button
            type="button"
            variant="outline"
            className="no-print"
            onClick={() => {
              win.reset();
              setOpen(true);
            }}
          >
            {t("DeliveryTime.agreedWindowChange")}
          </Button>
        )}
      </div>

      <p className="text-sm text-ink">{currentText ?? t("DeliveryTime.agreedWindowEmpty")}</p>

      {open && (
        <form
          noValidate
          className="space-y-3 no-print"
          onSubmit={(e) => {
            e.preventDefault();
            void win.save().then((ok) => {
              if (ok) setOpen(false);
            });
          }}
        >
          <DeliveryWindowFields value={win.form} onChange={win.setForm} disabled={win.saving} required methodId={order.delivery_method_id} />
          {win.error && <Notice tone="danger">{win.error}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={win.saving || !win.form.date}>{t("DeliveryTime.agreedWindowSave")}</Button>
            <Button type="button" variant="ghost" disabled={win.saving} onClick={() => setOpen(false)}>
              {t("DeliveryTime.agreedWindowCancel")}
            </Button>
          </div>
        </form>
      )}

      {win.history.length > 0 && (
        <div className="space-y-2 no-print">
          <h3 className="text-sm font-medium text-ink">{t("DeliveryTime.agreedWindowHistory")}</h3>
          <ul className="divide-y divide-border text-sm">
            {win.history.map((row) => (
              <li key={row.id} className="py-2">
                <p className="tabular text-xs text-muted-foreground">
                  {formatDateTime(row.changed_at)}
                  {" · "}
                  {row.changed_by_name ?? t("DeliveryTime.agreedWindowUnknownActor")}
                </p>
                <p className="text-ink">
                  <span className="text-muted-foreground line-through">
                    {(row.old_value ? orderTimeText(row.old_value, locale, t) : null) ?? "—"}
                  </span>
                  {" → "}
                  {(row.new_value ? orderTimeText(row.new_value, locale, t) : null) ?? "—"}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
