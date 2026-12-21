/**
 * Side panel of the platform store list (board 44): the selected store's owner and dates, four
 * facts, the plan payment that waits for it, and the actions the platform API offers today
 * (pause or open the shop window, the full detail page).
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { formatAzn } from "@/lib/format-money";
import { useI18n } from "@/lib/i18n/context";
import { loadPending, type PendingPlanInvoice } from "@/lib/platform/plan-payments";
import {
  fetchStore,
  metricsOf,
  pendingFor,
  setStoreLive,
  storeState,
  type StoreDetail,
} from "@/lib/platform/stores";
import { StorePaymentCard, type PaymentOutcome } from "./StorePaymentCard";

const ACTION = "flex h-[42px] items-center justify-between rounded-[10px] bg-background px-3 text-sm";

function day(iso: string | null, locale?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString(locale, { dateStyle: "medium" });
}

export function StoreSidePanel({ storeId, onChanged }: { storeId: string; onChanged: () => void }) {
  const { t, locale } = useI18n();
  const [store, setStore] = useState<StoreDetail | null>(null);
  const [invoices, setInvoices] = useState<PendingPlanInvoice[]>([]);
  const [failed, setFailed] = useState(false);
  const [outcome, setOutcome] = useState<PaymentOutcome | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setFailed(false);
      try {
        const [detail, pending] = await Promise.all([fetchStore(storeId, signal), loadPending().catch(() => [])]);
        if (signal?.aborted) return;
        setStore(detail);
        setInvoices(pending);
      } catch {
        if (!signal?.aborted) setFailed(true);
      }
    },
    [storeId],
  );

  useEffect(() => {
    const controller = new AbortController();
    setStore(null);
    setOutcome(null);
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const refresh = () => {
    void load();
    onChanged();
  };

  const toggleLive = async (live: boolean) => {
    setBusy(true);
    setOutcome(null);
    const ok = await setStoreLive(storeId, live);
    setBusy(false);
    if (!ok) setOutcome({ tone: "danger", text: t("PlatformConsole.panel.actionFailed") });
    refresh();
  };

  if (failed) return <Notice tone="danger">{t("PlatformConsole.panel.loadFailed")}</Notice>;
  if (!store) return <div className="d-skeleton h-64 rounded-[10px]" aria-busy="true" />;

  const state = storeState(store);
  const metrics = metricsOf(store);
  const pending = pendingFor(invoices, store.shared_store_id);
  const owner = store.owner_name ?? store.owner_email;
  const facts = [
    { label: t("PlatformConsole.panel.factPlan"), value: store.plan ?? t("PlatformConsole.stores.noPlan") },
    { label: t("PlatformConsole.panel.factOrders"), value: metrics?.order_count != null ? String(metrics.order_count) : "—" },
    { label: t("PlatformConsole.panel.factRevenue"), value: metrics ? formatAzn(metrics.revenue_total) : "—" },
  ];

  return (
    <div className="flex flex-col gap-4" data-testid="store-side-panel">
      <div className="flex flex-col gap-1">
        <strong className="text-xl font-semibold tracking-[-0.01em]">{store.name}</strong>
        <span className="text-[13px] text-muted-foreground">
          {[owner && t("PlatformConsole.panel.owner").replace("{owner}", owner),
            t("PlatformConsole.panel.since").replace("{date}", day(store.created_at, locale))]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <span className="flex flex-col gap-0.5 rounded-[10px] bg-background px-3 py-2.5">
          <span className="text-xs text-muted-foreground">{t("PlatformConsole.panel.factState")}</span>
          <span>
            <Badge variant={state.tone}>{t(`PlatformConsole.state.${state.key}`)}</Badge>
          </span>
        </span>
        {facts.map((f) => (
          <span key={f.label} className="flex flex-col gap-0.5 rounded-[10px] bg-background px-3 py-2.5">
            <span className="text-xs text-muted-foreground">{f.label}</span>
            <strong className="text-[15px] font-semibold tabular-nums">{f.value}</strong>
          </span>
        ))}
      </div>

      {outcome && <Notice tone={outcome.tone}>{outcome.text}</Notice>}
      {pending && (
        <StorePaymentCard
          key={pending.id}
          inv={pending}
          storeName={store.name}
          onDone={(o) => {
            setOutcome(o);
            refresh();
          }}
        />
      )}

      <div className="flex flex-col gap-2">
        <strong className="text-sm font-semibold">{t("PlatformConsole.panel.actions")}</strong>
        {store.platform_status === "active" && (
          <button type="button" disabled={busy} onClick={() => void toggleLive(false)} className={`d-press ${ACTION} text-destructive-text`}>
            {t("PlatformConsole.panel.suspend")}
          </button>
        )}
        {store.platform_status === "suspended" && (
          <button type="button" disabled={busy} onClick={() => void toggleLive(true)} className={`d-press ${ACTION}`}>
            {t("PlatformConsole.panel.reactivate")}
          </button>
        )}
        <Link href={`/platform/stores/${store.id}`} className={`d-press ${ACTION}`}>
          {t("PlatformConsole.panel.openDetail")}
          <span aria-hidden="true" className="text-subtle">→</span>
        </Link>
      </div>

      <p className="text-xs leading-normal text-muted-foreground">{t("PlatformConsole.panel.auditNote")}</p>
    </div>
  );
}
