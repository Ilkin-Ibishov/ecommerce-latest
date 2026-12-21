import { useEffect, useState } from "react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { useStoreSetting } from "@/lib/hooks/useStoreSetting";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

const VALID = /^[1-9][0-9]?$/;

/** #496 (BR-15): after this many failed attempts only the owner sends an order out again; 3 when unset. */
export function DeliveryMaxAttemptsInput() {
  const { t } = useI18n();
  const stored = useStoreSetting("delivery_max_attempts");
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setValue(stored ?? "3"), [stored]);
  const current = saved ?? stored ?? "3";
  const invalid = !VALID.test(value.trim());

  const save = async () => {
    if (invalid) return;
    setSaving(true);
    setError(null);
    try {
      await adminJson<{ success: boolean }>(apiUrl("/admin/settings"), {
        method: "PATCH",
        body: JSON.stringify({ delivery_max_attempts: value.trim() }),
      });
      setSaved(value.trim());
    } catch {
      setError(t("Admin.Common.error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="flex flex-wrap items-end gap-3 border-t border-border pt-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Field label={t("Admin.Delivery.maxAttempts")} hint={t("Admin.Delivery.maxAttemptsHint")}
        error={invalid ? t("Admin.Delivery.maxAttemptsInvalid") : undefined} className="w-full sm:w-auto sm:min-w-72">
        <Input value={value} inputMode="numeric" maxLength={2} disabled={saving} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <Button type="submit" variant="outline" disabled={saving || invalid || value.trim() === current}>{t("Admin.Delivery.maxAttemptsSave")}</Button>
      {error && <Notice tone="danger" className="basis-full">{error}</Notice>}
    </form>
  );
}
