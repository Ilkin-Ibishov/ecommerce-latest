import { useState } from "react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { useStoreSetting } from "@/lib/hooks/useStoreSetting";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";

/** Minutes; the store setting takes 0 to 720 and is 120 when unset. */
const CHOICES = ["30", "60", "90", "120", "180", "240"];

/** #617: how long from now a window must start to be offered (delivery_slot_lead_minutes). Saved on change. */
export function DeliverySlotLeadSelect() {
  const { t } = useI18n();
  const stored = useStoreSetting("delivery_slot_lead_minutes");
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = saved ?? stored ?? "120";
  const options = CHOICES.includes(current) ? CHOICES : [...CHOICES, current].sort((a, b) => Number(a) - Number(b));

  const label = (minutes: string) => {
    const n = Number(minutes);
    if (n % 60 === 0) return t("Admin.DeliverySlots.leadHours").replace("{n}", String(n / 60));
    return t("Admin.DeliverySlots.leadMinutes").replace("{n}", minutes);
  };

  const save = async (next: string) => {
    setSaving(true);
    setError(null);
    try {
      await adminJson<{ success: boolean }>(apiUrl("/admin/settings"), {
        method: "PATCH",
        body: JSON.stringify({ delivery_slot_lead_minutes: next }),
      });
      setSaved(next);
    } catch {
      setError(t("Admin.Common.error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <Field label={t("Admin.DeliverySlots.lead")} hint={t("Admin.DeliverySlots.leadHint")} className="w-full sm:max-w-xs">
        <NativeSelect value={current} disabled={saving} onChange={(e) => void save(e.target.value)}>
          {options.map((m) => <option key={m} value={m}>{label(m)}</option>)}
        </NativeSelect>
      </Field>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}
