import { useState } from "react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { useStoreSetting } from "@/lib/hooks/useStoreSetting";
import { Switch } from "@/components/ui/switch";
import { Notice } from "@/components/ui/notice";

/**
 * #493 (FR-10): the owner turns on a "preparing" step between the phone check and "ready to dispatch". Off by default;
 * the setting is the store_settings key delivery_preparing_step, which set_order_status reads.
 */
export function PreparingStepToggle() {
  const { t } = useI18n();
  const stored = useStoreSetting("delivery_preparing_step");
  const [override, setOverride] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checked = override ?? stored === "true";

  const save = async (next: boolean) => {
    setSaving(true);
    setError(null);
    try {
      await adminJson<{ success: boolean }>(apiUrl("/admin/settings"), {
        method: "PATCH",
        body: JSON.stringify({ delivery_preparing_step: next ? "true" : "false" }),
      });
      setOverride(next);
    } catch {
      setError(t("Admin.Common.error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2 border-t border-border pt-4">
      <Switch checked={checked} onCheckedChange={(next) => void save(next)} disabled={saving} label={t("Admin.Delivery.preparingStep")} />
      <p className="text-xs text-muted-foreground">{t("Admin.Delivery.preparingStepHint")}</p>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}
