import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { createClient } from "@/lib/supabase/client";
import { selectOrderWindowChanges } from "@/lib/queries/admin-reads";
import { useI18n } from "@/lib/i18n/context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { formatDateTime } from "@/lib/format-date";
import { bakuNow, canEditDeliveryWindow, isOrderWindowLate, orderTimeText, type OrderSchedule } from "@/lib/delivery-time";

interface WindowSnapshot { promised_from?: string | null; promised_to?: string | null; delivery_time_choice?: string | null; delivery_slot_start?: string | null; delivery_slot_end?: string | null; }
interface WindowChangeRow { id: string; changed_by: string | null; old_value: WindowSnapshot | null; new_value: WindowSnapshot | null; changed_at: string; }
type OrderRow = OrderSchedule & { id: string; status: string; is_pickup?: boolean | null };
const clock = (v: string | null | undefined) => (v ? v.slice(0, 5) : "");

/** #614: shows the agreed delivery/pickup window, late badge, edit form and history. */
export function OrderDeliveryWindowPanel({ order, canEdit, onSaved }: { order: OrderRow; canEdit: boolean; onSaved: () => void }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(order.promised_from ?? "");
  const [start, setStart] = useState(clock(order.delivery_slot_start));
  const [end, setEnd] = useState(clock(order.delivery_slot_end));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<WindowChangeRow[]>([]);
  const editable = canEdit && canEditDeliveryWindow(order);
  const late = isOrderWindowLate(order);
  const currentText = orderTimeText(order, locale, t);
  const minDay = bakuNow().day;

  const reset = useCallback(() => {
    setDate(order.promised_from ?? "");
    setStart(clock(order.delivery_slot_start));
    setEnd(clock(order.delivery_slot_end));
    setError(null);
  }, [order.promised_from, order.delivery_slot_start, order.delivery_slot_end]);

  const loadHistory = useCallback(async () => {
    try {
      const { data } = await selectOrderWindowChanges(createClient(), order.id);
      setHistory((data ?? []) as unknown as WindowChangeRow[]);
    } catch {
      setHistory([]);
    }
  }, [order.id]);

  useEffect(() => { reset(); void loadHistory(); }, [reset, loadHistory]);

  const save = async () => {
    if (!date || (start === "") !== (end === "") || (start !== "" && end <= start) || date < minDay) {
      setError(t("DeliveryTime.agreedWindowInvalid"));
      return;
    }
    setSaving(true); setError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/orders/${order.id}/delivery-window`), {
        method: "PATCH",
        body: JSON.stringify({ date, start: start || null, end: end || null }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error === "delivery_window_closed" ? t("DeliveryTime.agreedWindowClosed")
          : body.error === "invalid_delivery_window" ? t("DeliveryTime.agreedWindowInvalid") : t("DeliveryTime.agreedWindowFailed"));
        return;
      }
      setOpen(false);
      onSaved();
      await loadHistory();
    } catch {
      setError(t("DeliveryTime.agreedWindowFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="order-window" className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="order-window" className="text-base font-semibold tracking-[-0.01em] text-ink">
            {t(order.is_pickup ? "DeliveryTime.agreedWindowPickupTitle" : "DeliveryTime.agreedWindowTitle")}
          </h2>
          {late && <Badge variant="danger">{t("DeliveryTime.late")}</Badge>}
        </div>
        {editable && !open && (
          <Button type="button" variant="outline" className="no-print" onClick={() => { reset(); setOpen(true); }}>
            {t("DeliveryTime.agreedWindowChange")}
          </Button>
        )}
      </div>
      <p className="text-sm text-ink">{currentText ?? t("DeliveryTime.agreedWindowEmpty")}</p>
      {open && (
        <form noValidate className="space-y-3 no-print" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("DeliveryTime.dayLabel")} required>
              <Input type="date" min={minDay} value={date} disabled={saving} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label={t("DeliveryTime.agreedWindowFrom")}>
              <Input type="time" value={start} disabled={saving} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label={t("DeliveryTime.agreedWindowTo")}>
              <Input type="time" value={end} disabled={saving} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">{t("DeliveryTime.agreedWindowHint")}</p>
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving || !date}>{t("DeliveryTime.agreedWindowSave")}</Button>
            <Button type="button" variant="ghost" disabled={saving} onClick={() => setOpen(false)}>{t("DeliveryTime.agreedWindowCancel")}</Button>
          </div>
        </form>
      )}
      {history.length > 0 && (
        <div className="space-y-2 no-print">
          <h3 className="text-sm font-medium text-ink">{t("DeliveryTime.agreedWindowHistory")}</h3>
          <ul className="divide-y divide-border text-sm">
            {history.map((row) => (
              <li key={row.id} className="py-2">
                <p className="tabular text-xs text-muted-foreground">{formatDateTime(row.changed_at)}</p>
                <p className="text-ink">
                  <span className="text-muted-foreground line-through">{(row.old_value ? orderTimeText(row.old_value, locale, t) : null) ?? "—"}</span>
                  {" → "}{(row.new_value ? orderTimeText(row.new_value, locale, t) : null) ?? "—"}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
