import type { DashboardKpis, RecentOrder, SignalsSummary } from "@/components/admin/dashboard/dashboard-summary";
import { AGED_HOLD_HOURS_DEFAULT, agedOrderHoldsHref } from "@/lib/queries/order-aged-holds";
import type { LowStockSignalVariant } from "./types";
import { pluralKey } from "@/lib/i18n/plural";
import { extractLowStockProductIds } from "@/lib/inventory/low-stock-ids";
import { orderLabel } from "@workspace/common";

export type QueueTone = "urgent" | "warn" | "calm";

export interface QueueItem {
  id: string;
  tone: QueueTone;
  title: string;
  /** Shown after the title and never cut, however long the title is. */
  amount?: string;
  meta: string;
  href: string;
  actionKey: string;
  phone?: string | null;
}

const MAX_ORDER_ROWS = 3;

/** Products low on stock: the signals summary when loaded, else the length of the loaded list. */
export function lowStockCount(signals: SignalsSummary | null, lowStockSignals: LowStockSignalVariant[]): number {
  return signals?.low_stock_count ?? lowStockSignals.length;
}

/**
 * Distinct products shown by `/admin/inventory?filter=low_stock` (excludes `status === "out"`, aligned with
 * `useInventoryData` / CAT-023) so TodayTiles' count matches the filtered list it links to.
 */
export function lowStockOnlyCount(signals: SignalsSummary | null, lowStockSignals: LowStockSignalVariant[]): number {
  if (lowStockSignals.length > 0) return extractLowStockProductIds(lowStockSignals).size;
  if (signals) return Math.max(0, signals.low_stock_count - (signals.out_of_stock_count ?? 0));
  return 0;
}

/**
 * Builds "Waiting for you" from data the Today screen already loads: orders still waiting to be
 * confirmed (from the recent orders list and the period's pending count) and the stock signals.
 * Most urgent first: orders, then stock running out, then reorder and unsold stock.
 */
export function buildQueue(
  t: (key: string) => string,
  kpis: DashboardKpis,
  recentOrders: RecentOrder[],
  signals: SignalsSummary | null,
  lowStockSignals: LowStockSignalVariant[],
  agedOrderHoldsCount = 0,
  locale?: string,
): QueueItem[] {
  const items: QueueItem[] = [];
  const pending = recentOrders.filter((o) => o.status === "pending");
  for (const o of pending.slice(0, MAX_ORDER_ROWS)) {
    const name = o.customer_name?.trim() || o.customer_phone || "—";
    items.push({
      id: `order-${o.id}`,
      tone: "urgent",
      title: `${orderLabel(o)} · ${name}`,
      amount: `${Number(o.total_azn).toFixed(2)} AZN`,
      meta: t("Admin.Shell.todayPendingMeta"),
      href: `/admin/orders/${o.id}`,
      actionKey: "Admin.Shell.todayOpen",
      phone: o.customer_phone,
    });
  }
  const shown = Math.min(pending.length, MAX_ORDER_ROWS);
  const morePending = Math.max(kpis.pendingCurrent, pending.length) - shown;
  if (morePending > 0) {
    items.push({
      id: "more-pending",
      tone: "urgent",
      title: t("Admin.Shell.todayMorePending").replace("{count}", String(morePending)),
      meta: t("Admin.Shell.todayMorePendingMeta"),
      href: "/admin/orders?status=pending",
      actionKey: "Admin.Shell.todaySeeList",
    });
  }
  if (agedOrderHoldsCount > 0) {
    items.push({
      id: "aged-order-holds",
      tone: "warn",
      title: t(pluralKey(locale, agedOrderHoldsCount, {
        one: "Admin.Shell.todayAgedHoldsOne",
        few: "Admin.Shell.todayAgedHoldsFew",
        many: "Admin.Shell.todayAgedHolds",
      })).replace("{count}", String(agedOrderHoldsCount)).replace("{hours}", AGED_HOLD_HOURS_DEFAULT),
      meta: t("Admin.Shell.todayAgedHoldsMeta"),
      href: agedOrderHoldsHref(),
      actionKey: "Admin.Shell.todaySeeList",
    });
  }
  const low = lowStockCount(signals, lowStockSignals);
  if (low > 0) {
    const out = signals?.out_of_stock_count ?? lowStockSignals.filter((s) => s.status === "out" || s.available_quantity <= 0).length;
    items.push({
      id: "low-stock",
      tone: "warn",
      title: t("Admin.Shell.todayLowStock").replace("{count}", String(low)),
      meta: out > 0 ? t("Admin.Shell.todayLowStockMeta").replace("{count}", String(out)) : t("Admin.Shell.todayLowStockMetaNone"),
      href: "/admin/inventory?filter=low_stock",
      actionKey: "Admin.Shell.todaySeeList",
    });
  }
  const reorder = signals?.reorder_suggestions_count ?? 0;
  if (reorder > 0) {
    items.push({
      id: "reorder",
      tone: "warn",
      title: t("Admin.Shell.todayReorder").replace("{count}", String(reorder)),
      meta: t("Admin.Shell.todayReorderMeta"),
      href: "/admin/inventory/reorder",
      actionKey: "Admin.Shell.todayLook",
    });
  }
  const dead = signals?.dead_stock_count ?? 0;
  if (dead > 0) {
    items.push({
      id: "not-selling",
      tone: "calm",
      title: t("Admin.Shell.todayNotSelling").replace("{count}", String(dead)),
      meta: t("Admin.Shell.todayNotSellingMeta"),
      href: "/admin/inventory?filter=not_selling",
      actionKey: "Admin.Shell.todayLook",
    });
  }
  return items;
}
