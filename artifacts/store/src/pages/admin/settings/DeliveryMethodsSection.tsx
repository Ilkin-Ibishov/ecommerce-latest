import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { apiJson } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/context";
import type { DeliveryCity } from "@/lib/delivery";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { DeliveryMethodForm, EMPTY_DRAFT, draftToBody, type DeliveryKind, type MethodDraft } from "./DeliveryMethodForm";

export interface AdminDeliveryMethod {
  id: string;
  name: string;
  price: number;
  free_over: number | null;
  eta_min_days: number | null;
  eta_max_days: number | null;
  reach_all: boolean;
  is_pickup: boolean;
  kind: DeliveryKind;
  default_carrier_name: string | null;
  is_active: boolean;
  position: number;
  cities: string[];
}

const toDraft = (m: AdminDeliveryMethod): MethodDraft => ({
  name: m.name,
  price: String(m.price),
  free_over: m.free_over === null ? "" : String(m.free_over),
  eta_min_days: m.eta_min_days === null ? "" : String(m.eta_min_days),
  eta_max_days: m.eta_max_days === null ? "" : String(m.eta_max_days),
  reach_all: m.reach_all,
  kind: m.kind,
  default_carrier_name: m.default_carrier_name ?? "",
  is_active: m.is_active,
  cities: m.cities,
});

/**
 * S10: the store's delivery methods (owner). Each has a price, an optional "free over" amount, the cities it reaches
 * and a delivery time. With no method the store keeps its old fee rule; with methods but none switched on it takes
 * no orders. The ready-made list adds three common methods to an empty store.
 */
export function DeliveryMethodsSection({ onCountChange }: { onCountChange?: (count: number) => void }) {
  const { t } = useI18n();
  const [methods, setMethods] = useState<AdminDeliveryMethod[] | null>(null);
  const [cities, setCities] = useState<DeliveryCity[]>([]);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await adminJson<AdminDeliveryMethod[]>(apiUrl("/admin/delivery-methods"));
      if (!Array.isArray(list)) throw new Error("Unexpected delivery methods answer");
      setMethods(list);
      onCountChange?.(list.length);
    } catch {
      setError(t("Admin.Delivery.loadMethodsFailed"));
    }
  }, [onCountChange, t]);

  useEffect(() => {
    void load();
    apiJson<DeliveryCity[]>("/delivery-cities")
      .then((c) => setCities(Array.isArray(c) ? c : []))
      .catch(() => setCities([]));
  }, [load]);

  const call = async (path: string, init: RequestInit) => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl(path), init);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const key = `Admin.Delivery.err_${String(body?.error ?? "")}`;
        setError(t(key) === key ? t("Admin.Delivery.saveFailed") : t(key));
        return false;
      }
      setEditing(null);
      await load();
      return true;
    } catch {
      setError(t("Admin.Common.networkError"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = (id: string | null, d: MethodDraft) => {
    const { body, error: fieldError } = draftToBody(d);
    if (!body) {
      setError(t(fieldError ?? "Admin.Delivery.saveFailed"));
      return;
    }
    void call(id ? `/admin/delivery-methods/${id}` : "/admin/delivery-methods", { method: id ? "PATCH" : "POST", body: JSON.stringify(body) });
  };

  const remove = (m: AdminDeliveryMethod) => {
    if (!window.confirm(t("Admin.Delivery.deleteConfirm").replace("{name}", m.name))) return;
    void call(`/admin/delivery-methods/${m.id}`, { method: "DELETE" });
  };

  const noneActive = methods !== null && methods.length > 0 && !methods.some((m) => m.is_active);

  return (
    <div className="space-y-4" data-testid="delivery-methods">
      <div className="space-y-1">
        <h3 className="font-semibold text-sm">{t("Admin.Delivery.methodsTitle")}</h3>
        <p className="text-xs text-muted-foreground">{t("Admin.Delivery.methodsHint")}</p>
      </div>
      {methods !== null && methods.length === 0 && (
        <Notice tone="info">{t("Admin.Delivery.emptyLegacy")}</Notice>
      )}
      {noneActive && <Notice tone="warning">{t("Admin.Delivery.allOff")}</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}

      <ul className="divide-y divide-border rounded-lg border border-border empty:hidden">
        {(methods ?? []).map((m) => (
          <li key={m.id} className="space-y-3 p-3">
            {editing === m.id ? (
              <DeliveryMethodForm initial={toDraft(m)} cities={cities} busy={busy} onSave={(d) => save(m.id, d)} onCancel={() => setEditing(null)} />
            ) : (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {m.name}
                    {!m.is_active && <span className="ml-2 text-xs text-muted-foreground">{t("Admin.Delivery.off")}</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {[
                      m.price === 0 ? t("Admin.Delivery.freeLabel") : `${m.price.toFixed(2)} AZN`,
                      m.free_over !== null ? t("Admin.Delivery.freeOverShort").replace("{amount}", m.free_over.toFixed(2)) : null,
                      m.default_carrier_name ? `${t(`Admin.Delivery.kind_${m.kind}`)}: ${m.default_carrier_name}` : t(`Admin.Delivery.kind_${m.kind}`),
                      m.reach_all ? t("Admin.Delivery.reachAll") : t("Admin.Delivery.cityCount").replace("{count}", String(m.cities.length)),
                    ].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setEditing(m.id)}>{t("Admin.Delivery.edit")}</Button>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => remove(m)}>{t("Admin.Delivery.delete")}</Button>
              </div>
            )}
          </li>
        ))}
      </ul>

      {editing === "new" ? (
        <DeliveryMethodForm initial={EMPTY_DRAFT} cities={cities} busy={busy} onSave={(d) => save(null, d)} onCancel={() => setEditing(null)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={busy || methods === null} onClick={() => setEditing("new")}>{t("Admin.Delivery.addMethod")}</Button>
          {methods !== null && methods.length === 0 && (
            <Button type="button" variant="outline" disabled={busy} onClick={() => void call("/admin/delivery-methods/preset", { method: "POST" })}>
              {t("Admin.Delivery.addPreset")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
