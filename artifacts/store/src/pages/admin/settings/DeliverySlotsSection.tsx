import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { DeliverySettingSwitch } from "./DeliverySettingSwitch";
import { DeliverySlotLeadSelect } from "./DeliverySlotLeadSelect";
import { DeliverySlotForm, EMPTY_SLOT, slotBody, type SlotDraft } from "./DeliverySlotForm";

interface AdminSlot {
  id: string;
  is_pickup: boolean;
  start: string;
  end: string;
  capacity: number | null;
}

type Editing = { id: string } | { add: "delivery" | "pickup" } | null;

/**
 * #617: the hours a customer picks after the day, per store. The switch is off when unset; on, a kind (delivery or
 * pickup) with no window keeps day-only answers. Orders keep their own hours, so an edit or a delete moves none.
 */
export function DeliverySlotsSection() {
  const { t } = useI18n();
  const [slots, setSlots] = useState<AdminSlot[] | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const schedule = await adminJson<{ slots: AdminSlot[] }>(apiUrl("/admin/delivery-schedule"));
      if (!Array.isArray(schedule?.slots)) throw new Error("Unexpected delivery schedule answer");
      setSlots(schedule.slots);
    } catch {
      setError(t("Admin.DeliverySlots.loadFailed"));
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const call = async (path: string, init: RequestInit) => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(path), init);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const key = `Admin.DeliverySlots.err_${String(body?.error ?? "")}`;
        setError(t(key) === key ? t("Admin.DeliverySlots.saveFailed") : t(key));
        return;
      }
      if (Array.isArray(body?.slots)) setSlots(body.slots);
      setEditing(null);
    } catch {
      setError(t("Admin.Common.networkError"));
    } finally {
      setBusy(false);
    }
  };

  const save = (d: SlotDraft, target: Exclude<Editing, null>) => {
    const { body, error: fieldError } = slotBody(d);
    if (!body) {
      setError(t(fieldError ?? "Admin.DeliverySlots.saveFailed"));
      return;
    }
    if ("id" in target) void call(`/admin/delivery-schedule/slots/${target.id}`, { method: "PATCH", body: JSON.stringify(body) });
    else void call("/admin/delivery-schedule/slots", { method: "POST", body: JSON.stringify({ ...body, is_pickup: target.add === "pickup" }) });
  };

  const remove = (s: AdminSlot) => {
    if (!window.confirm(t("Admin.DeliverySlots.deleteConfirm").replace("{hours}", `${s.start}–${s.end}`))) return;
    void call(`/admin/delivery-schedule/slots/${s.id}`, { method: "DELETE" });
  };

  const list = (kind: "delivery" | "pickup") => {
    const rows = (slots ?? []).filter((s) => s.is_pickup === (kind === "pickup"));
    return (
      <div className="space-y-2" data-testid={`delivery-slots-${kind}`}>
        <h4 className="text-[13px] font-medium">{t(`Admin.DeliverySlots.${kind}Title`)}</h4>
        {slots !== null && rows.length === 0 && <p className="text-xs text-muted-foreground">{t("Admin.DeliverySlots.none")}</p>}
        <ul className="divide-y divide-border rounded-lg border border-border empty:hidden">
          {rows.map((s) => (
            <li key={s.id} className="p-3">
              {editing && "id" in editing && editing.id === s.id ? (
                <DeliverySlotForm initial={{ start: s.start, end: s.end, capacity: s.capacity === null ? "" : String(s.capacity) }}
                  busy={busy} onSave={(d) => save(d, editing)} onCancel={() => setEditing(null)} />
              ) : (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <p className="min-w-0 flex-1">
                    <span className="font-medium tabular-nums">{s.start}–{s.end}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {s.capacity === null ? t("Admin.DeliverySlots.noLimit") : t("Admin.DeliverySlots.limitShort").replace("{n}", String(s.capacity))}
                    </span>
                  </p>
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setEditing({ id: s.id })}>{t("Admin.DeliverySlots.edit")}</Button>
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => remove(s)}>{t("Admin.DeliverySlots.delete")}</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {editing && "add" in editing && editing.add === kind ? (
          <DeliverySlotForm initial={EMPTY_SLOT} busy={busy} onSave={(d) => save(d, editing)} onCancel={() => setEditing(null)} />
        ) : (
          <Button type="button" variant="secondary" size="sm" disabled={busy || slots === null} onClick={() => setEditing({ add: kind })}>
            {t("Admin.DeliverySlots.add")}
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 border-t border-border pt-4" data-testid="delivery-slots">
      <h3 className="font-semibold text-sm">{t("Admin.DeliverySlots.title")}</h3>
      <DeliverySettingSwitch settingKey="delivery_slots_enabled" labelKey="Admin.DeliverySlots.switch"
        hintKey="Admin.DeliverySlots.switchHint" defaultOn={false} divided={false} />
      <DeliverySlotLeadSelect />
      {error && <Notice tone="danger">{error}</Notice>}
      {list("delivery")}
      {list("pickup")}
    </div>
  );
}
