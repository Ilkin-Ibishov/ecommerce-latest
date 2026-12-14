import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import type { DeliveryCity } from "@/lib/delivery";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export interface MethodDraft {
  name: string;
  price: string;
  free_over: string;
  eta_min_days: string;
  eta_max_days: string;
  reach_all: boolean;
  is_pickup: boolean;
  is_active: boolean;
  cities: string[];
}

export const EMPTY_DRAFT: MethodDraft = {
  name: "", price: "0", free_over: "", eta_min_days: "", eta_max_days: "",
  reach_all: false, is_pickup: false, is_active: true, cities: [],
};

const num = (v: string) => (v.trim() === "" ? null : Number(v));

/** The body POST/PATCH /admin/delivery-methods takes, or a field error key. */
export function draftToBody(d: MethodDraft): { body?: Record<string, unknown>; error?: string } {
  if (!d.name.trim()) return { error: "Admin.Delivery.err_name_required" };
  const price = Number(d.price);
  if (!Number.isFinite(price) || price < 0) return { error: "Admin.Delivery.err_price" };
  const freeOver = num(d.free_over);
  if (freeOver !== null && !(freeOver > 0)) return { error: "Admin.Delivery.err_free_over" };
  const min = num(d.eta_min_days);
  const max = num(d.eta_max_days);
  if ((min !== null && !Number.isInteger(min)) || (max !== null && !Number.isInteger(max)) || (min !== null && max !== null && min > max)) {
    return { error: "Admin.Delivery.err_eta" };
  }
  if (!d.reach_all && d.cities.length === 0) return { error: "Admin.Delivery.err_no_cities" };
  return {
    body: {
      name: d.name.trim(), price, free_over: freeOver, eta_min_days: min, eta_max_days: max,
      reach_all: d.reach_all, is_pickup: d.is_pickup, is_active: d.is_active, cities: d.reach_all ? [] : d.cities,
    },
  };
}

/** S10: add or change one delivery method (owner only). */
export function DeliveryMethodForm({ initial, cities, busy, onSave, onCancel }: {
  initial: MethodDraft;
  cities: DeliveryCity[];
  busy: boolean;
  onSave: (d: MethodDraft) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [d, setD] = useState(initial);
  const set = (patch: Partial<MethodDraft>) => setD((x) => ({ ...x, ...patch }));
  const regions = [...new Set(cities.map((c) => c.region))];
  const toggleCity = (name: string) =>
    set({ cities: d.cities.includes(name) ? d.cities.filter((c) => c !== name) : [...d.cities, name] });

  return (
    <form
      noValidate
      className="space-y-4 rounded-lg border border-border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(d);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Admin.Delivery.name")} required>
          <Input value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} autoComplete="off" />
        </Field>
        <Field label={t("Admin.Delivery.price")} required>
          <Input type="number" inputMode="decimal" step="0.01" min="0" value={d.price} onChange={(e) => set({ price: e.target.value })} />
        </Field>
        <Field label={t("Admin.Delivery.freeOver")} hint={t("Admin.Delivery.freeOverHint")}>
          <Input type="number" inputMode="decimal" step="0.01" min="0.01" value={d.free_over} onChange={(e) => set({ free_over: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("Admin.Delivery.etaMin")}>
            <Input type="number" inputMode="numeric" min="0" max="60" value={d.eta_min_days} onChange={(e) => set({ eta_min_days: e.target.value })} />
          </Field>
          <Field label={t("Admin.Delivery.etaMax")}>
            <Input type="number" inputMode="numeric" min="0" max="60" value={d.eta_max_days} onChange={(e) => set({ eta_max_days: e.target.value })} />
          </Field>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-primary" checked={d.is_active} onChange={(e) => set({ is_active: e.target.checked })} />{t("Admin.Delivery.active")}</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-primary" checked={d.is_pickup} onChange={(e) => set({ is_pickup: e.target.checked })} />{t("Admin.Delivery.isPickup")}</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-primary" checked={d.reach_all} onChange={(e) => set({ reach_all: e.target.checked })} />{t("Admin.Delivery.reachAll")}</label>
      </div>
      {!d.reach_all && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("Admin.Delivery.cities").replace("{count}", String(d.cities.length))}</legend>
          <div className="max-h-64 space-y-3 overflow-y-auto rounded-md border border-border p-3">
            {regions.map((region) => (
              <div key={region}>
                <p className="mb-1 text-xs font-semibold text-muted-foreground">{region}</p>
                <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                  {cities.filter((c) => c.region === region).map((c) => (
                    <label key={c.name} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" className="accent-primary" checked={d.cities.includes(c.name)} onChange={() => toggleCity(c.name)} />
                      {c.name}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </fieldset>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{t("Admin.Delivery.save")}</Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>{t("Admin.Delivery.cancel")}</Button>
      </div>
    </form>
  );
}
