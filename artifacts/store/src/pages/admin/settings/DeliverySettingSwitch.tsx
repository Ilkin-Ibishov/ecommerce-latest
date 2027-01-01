import { useState } from "react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { useStoreSetting } from "@/lib/hooks/useStoreSetting";
import { invalidateSettingsCache } from "@/lib/settings/context";
import { Switch } from "@/components/ui/switch";
import { Notice } from "@/components/ui/notice";

type DeliverySettingKey =
  | "delivery_preparing_step" | "delivery_self_delivery" | "delivery_failed_owner_whatsapp" | "delivery_slots_enabled"
  | "recipient_orders_enabled" | "recipient_pays_enabled";

/**
 * An on/off delivery setting in store_settings, read and saved through /admin/settings.
 * #493 (FR-10) delivery_preparing_step: off when unset. #494 (BR-11, Q-10) delivery_self_delivery: unset, on only in a
 * store with no courier (the caller passes what the server says). #496 delivery_failed_owner_whatsapp: on when unset.
 * #617 delivery_slots_enabled: off when unset. #287 recipient_orders_enabled and recipient_pays_enabled (gift orders): off when unset.
 */
export function DeliverySettingSwitch({ settingKey, labelKey, hintKey, defaultOn, divided = true, disabled = false, onToggled }: {
  settingKey: DeliverySettingKey;
  labelKey: string;
  hintKey: string;
  defaultOn: boolean;
  /** A line above it, as a row of the delivery tab; false inside a section that has its own. */
  divided?: boolean;
  disabled?: boolean;
  onToggled?: (next: boolean) => void;
}) {
  const { t } = useI18n();
  const stored = useStoreSetting(settingKey);
  const [override, setOverride] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checked = override ?? (stored === null ? defaultOn : stored === "true");

  const save = async (next: boolean) => {
    setSaving(true);
    setError(null);
    try {
      await adminJson<{ success: boolean }>(apiUrl("/admin/settings"), {
        method: "PATCH",
        body: JSON.stringify({ [settingKey]: next ? "true" : "false" }),
      });
      invalidateSettingsCache();
      setOverride(next);
      onToggled?.(next);
    } catch {
      setError(t("Admin.Common.error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={divided ? "space-y-2 border-t border-border pt-4" : "space-y-2"}>
      <Switch checked={checked} onCheckedChange={(next) => void save(next)} disabled={saving || disabled} label={t(labelKey)} />
      <p className="text-xs text-muted-foreground">{t(hintKey)}</p>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}
