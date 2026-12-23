import type { DashboardKpis, RecentOrder, SignalsSummary } from "@/components/admin/dashboard/dashboard-summary";
import type { MissingRateChannel, TodayBankSummary } from "@/components/admin/money/money-api";
import { formatAzn } from "@/lib/format-money";
import { AGED_HOLD_HOURS_DEFAULT, agedOrderHoldsHref } from "@/lib/queries/order-aged-holds";
import type { LowStockSignalVariant } from "./types";

export interface TodayBankQueueInput {
  isOwner: boolean;
  channelsMissingRate?: MissingRateChannel[];
  todayBank?: TodayBankSummary | null;
}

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
 * Builds "Waiting for you" from data the Today screen already loads: orders still waiting to be
 * confirmed (from the recent orders list and the period's pending count) and the stock signals.
 * Most urgent first: orders, then stock running out, then reorder and unsold stock.
 */
function buildTodayBankItem(t: (key: string) => string, tb: TodayBankSummary): QueueItem | null {
  const cardGross = Number(tb.card_gross ?? 0);
  const knownComm = Number(tb.known_commission ?? 0);
  const transfer = Number(tb.card_to_card ?? 0);
  const hasCardActivity =
    cardGross !== 0 || knownComm !== 0 || tb.has_missing_rate || (tb.by_channel?.length ?? 0) > 0;
  if (!hasCardActivity && transfer === 0) return null;

  if (!hasCardActivity && transfer !== 0) {
    return {
      id: "today-bank-expected",
      tone: "calm",
      title: t("Admin.Shell.todayBankExpected"),
      amount: formatAzn(transfer),
      meta: t("Admin.Shell.todayBankMetaTransferOnly"),
      href: "/admin/money",
      actionKey: "Admin.Shell.todayLook",
    };
  }

  if (tb.has_missing_rate || tb.expected_net === null || tb.estimated_commission === null) {
    const grossTotal = cardGross + transfer;
    const meta =
      transfer !== 0
        ? t("Admin.Shell.todayBankMetaMissingRateWithTransfer")
            .replace("{gross}", formatAzn(cardGross))
            .replace("{transfer}", formatAzn(transfer))
        : t("Admin.Shell.todayBankMetaMissingRate").replace("{gross}", formatAzn(cardGross));
    return {
      id: "today-bank-expected",
      tone: "warn",
      title: t("Admin.Shell.todayBankExpected"),
      amount: formatAzn(grossTotal),
      meta,
      href: "/admin/money",
      actionKey: "Admin.Shell.todayLook",
    };
  }

  const expected = tb.total_expected ?? tb.expected_net;
  const comm = Number(tb.estimated_commission);
  const commTerm = comm < 0 ? `+ ${formatAzn(-comm)}` : `− ${formatAzn(comm)}`;
  const meta =
    transfer !== 0
      ? t("Admin.Shell.todayBankMetaCardAndTransfer")
          .replace("{gross}", formatAzn(cardGross))
          .replace("− {commission}", commTerm)
          .replace("{commission}", formatAzn(comm))
          .replace("{transfer}", formatAzn(transfer))
      : t("Admin.Shell.todayBankMetaCardOnly")
          .replace("{gross}", formatAzn(cardGross))
          .replace("− {commission}", commTerm)
          .replace("{commission}", formatAzn(comm));
  return {
    id: "today-bank-expected",
    tone: "calm",
    title: t("Admin.Shell.todayBankExpected"),
    amount: formatAzn(expected),
    meta,
    href: "/admin/money",
    actionKey: "Admin.Shell.todayLook",
  };
}

export function buildQueue(
  t: (key: string) => string,
  kpis: DashboardKpis,
  recentOrders: RecentOrder[],
  signals: SignalsSummary | null,
  lowStockSignals: LowStockSignalVariant[],
  agedOrderHoldsCount = 0,
  bankToday: TodayBankQueueInput | null = null,
): QueueItem[] {
  const items: QueueItem[] = [];
  const pending = recentOrders.filter((o) => o.status === "pending");
  for (const o of pending.slice(0, MAX_ORDER_ROWS)) {
    const name = o.customer_name?.trim() || o.customer_phone || "—";
    items.push({
      id: `order-${o.id}`,
      tone: "urgent",
      title: `#${String(o.id).slice(0, 8).toUpperCase()} · ${name}`,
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
      title: t("Admin.Shell.todayAgedHolds").replace("{count}", String(agedOrderHoldsCount)).replace("{hours}", AGED_HOLD_HOURS_DEFAULT),
      meta: t("Admin.Shell.todayAgedHoldsMeta"),
      href: agedOrderHoldsHref(),
      actionKey: "Admin.Shell.todaySeeList",
    });
  }
  if (bankToday?.isOwner && bankToday.channelsMissingRate?.length) {
    for (const ch of bankToday.channelsMissingRate) {
      const displayLabel =
        ch.kind === "installment" && ch.term_months
          ? `${ch.label} (${ch.term_months} ${t("Admin.Money.monthsShort")})`
          : ch.label;
      items.push({
        id: `missing-bank-rate-${ch.id}`,
        tone: "warn",
        title: t("Admin.Shell.todayMissingBankRate").replace("{label}", displayLabel),
        meta: t("Admin.Shell.todayMissingBankRateMeta"),
        href: "/admin/settings?tab=bank",
        actionKey: "Admin.Shell.todaySetRate",
      });
    }
  }
  const todayBankItem = bankToday?.isOwner && bankToday.todayBank ? buildTodayBankItem(t, bankToday.todayBank) : null;
  if (todayBankItem && todayBankItem.tone === "warn") {
    items.push(todayBankItem);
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
  if (todayBankItem && todayBankItem.tone !== "warn") {
    items.push(todayBankItem);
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
