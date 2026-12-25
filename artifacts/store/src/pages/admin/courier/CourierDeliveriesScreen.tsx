import { useCallback, useEffect, useState } from "react";
import { Phone, RefreshCw } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { getStatusLabelFactory } from "../order-detail/status-label";
import { CourierDeliveryCard, type CourierOrder } from "./CourierDeliveryCard";
import { orderLabel } from "@workspace/common";

/**
 * S10: what a courier sees after signing in. Their open deliveries first (with the customer's phone and what to
 * collect), then those finished in the last day. They mark each one on the way, delivered or refused, and leave a note.
 */
export function CourierDeliveriesScreen({ onSignOut }: { onSignOut: () => void }) {
  const { t } = useI18n();
  const statusLabel = getStatusLabelFactory(t);
  const [orders, setOrders] = useState<CourierOrder[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    try {
      setOrders(await adminJson<CourierOrder[]>(apiUrl("/courier/orders")));
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (id: string, path: string, init: RequestInit): Promise<string | null> => {
    try {
      const res = await adminFetch(apiUrl(`/courier/orders/${id}/${path}`), init);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const key = `Admin.Delivery.err_${String(body?.error ?? "")}`;
        const text = t(key);
        return text === key ? t("Admin.Delivery.actionFailed") : text;
      }
      await load();
      return null;
    } catch {
      return t("Admin.Common.networkError");
    }
  };

  // #493: a failed attempt stays with the courier (the goods are with them) until the shop sends it out again.
  const OPEN = ["ready_for_dispatch", "shipped", "delivery_failed"];
  const open = (orders ?? []).filter((o) => OPEN.includes(o.status));
  const finished = (orders ?? []).filter((o) => !OPEN.includes(o.status));

  return (
    <div className="admin-theme min-h-screen bg-background text-foreground" data-testid="admin-courier-screen">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-background/95 px-4 py-2.5 backdrop-blur">
        <h1 className="flex-1 text-lg font-semibold tracking-[-0.02em] text-ink">{t("Admin.Delivery.myDeliveries")}</h1>
        <Button type="button" variant="outline" className="size-11 rounded-[10px] p-0" onClick={() => void load()} aria-label={t("Admin.Delivery.refresh")}>
          <RefreshCw size={16} aria-hidden="true" />
        </Button>
        <Button type="button" variant="outline" className="min-h-11 rounded-[10px]" onClick={onSignOut}>{t("Admin.Layout.signOut")}</Button>
      </header>
      <main className="mx-auto max-w-xl space-y-6 px-4 py-4">
        {loadError && <Notice tone="danger">{t("Admin.Delivery.loadFailed")}</Notice>}
        {orders === null && !loadError && <p className="text-muted-foreground">{t("Admin.Common.loading")}</p>}
        {orders !== null && (
          <section aria-labelledby="courier-open" className="space-y-3">
            <h2 id="courier-open" className="text-sm font-semibold text-ink">{t("Admin.Delivery.openTitle").replace("{count}", String(open.length))}</h2>
            {open.length === 0 && <p className="text-sm text-muted-foreground">{t("Admin.Delivery.emptyOpen")}</p>}
            {open.map((o) => (
              <CourierDeliveryCard key={o.id} order={o} statusLabel={statusLabel} act={act} />
            ))}
          </section>
        )}
        {finished.length > 0 && (
          <section aria-labelledby="courier-done" className="space-y-2">
            <h2 id="courier-done" className="text-sm font-semibold text-ink">{t("Admin.Delivery.finishedTitle")}</h2>
            <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
              {finished.map((o) => (
                <li key={o.id} className="flex justify-between gap-3 px-4 py-3 text-sm">
                  <span>{orderLabel(o)} · {o.customer_name}</span>
                  <span className="text-muted-foreground">{statusLabel(o.status)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="flex items-center gap-2 text-xs text-muted-foreground"><Phone size={12} aria-hidden="true" />{t("Admin.Delivery.phoneHidden")}</p>
      </main>
    </div>
  );
}
