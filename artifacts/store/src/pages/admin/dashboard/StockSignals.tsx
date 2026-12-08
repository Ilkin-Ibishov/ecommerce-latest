import { Link } from "wouter";
import { AlertTriangle } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { Skeleton } from "@/components/admin/dashboard/DashboardWidgets";
import type { SignalsSummary } from "@/components/admin/dashboard/dashboard-summary";
import type { LowStockSignalVariant } from "./types";

interface Props {
  loading: boolean;
  failed?: boolean;
  signals: SignalsSummary | null;
  lowStockSignals: LowStockSignalVariant[];
}

export function StockSignalsSummary({ loading, failed, signals, lowStockSignals }: Props) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
        {t("Admin.Dashboard.stockSignals")}
      </h2>
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="bg-card border border-border rounded-xl p-5 space-y-3">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-7 w-16" />
              <Skeleton className="h-3 w-32" />
            </div>
          ))}
        </div>
      ) : failed && !signals ? (
        <div role="alert" className="bg-card border border-destructive/40 text-destructive rounded-xl p-5 text-sm">
          {t("Admin.Common.error")}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Link href="/admin/inventory?filter=low_stock" className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl">
            <div className="bg-card border border-border hover:border-amber-500/50 transition rounded-xl p-5 flex flex-col gap-1.5 cursor-pointer">
              <p className="text-xs text-muted-foreground uppercase tracking-wide">{t("Admin.Dashboard.signalLowStock")}</p>
              <p className="text-2xl font-bold text-amber-500">{signals ? signals.low_stock_count : lowStockSignals.length}</p>
              <p className="text-xs text-muted-foreground">
                {signals ? `${signals.out_of_stock_count} ${t("Admin.Dashboard.outOfStock")}` : t("Admin.Dashboard.signalLowStockSub")}
              </p>
            </div>
          </Link>
          <Link href="/admin/inventory?filter=not_selling" className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl">
            <div className="bg-card border border-border hover:border-red-500/50 transition rounded-xl p-5 flex flex-col gap-1.5 cursor-pointer">
              <p className="text-xs text-muted-foreground uppercase tracking-wide">{t("Admin.Dashboard.signalNotSelling")}</p>
              <p className="text-2xl font-bold text-red-400">{signals?.dead_stock_count ?? 0}</p>
              <p className="text-xs text-muted-foreground">{t("Admin.Dashboard.signalNotSellingSub")}</p>
            </div>
          </Link>
          <Link href="/admin/inventory/reorder" className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl">
            <div className="bg-card border border-border hover:border-primary/50 transition rounded-xl p-5 flex flex-col gap-1.5 cursor-pointer">
              <p className="text-xs text-muted-foreground uppercase tracking-wide">{t("Admin.Dashboard.signalReorder")}</p>
              <p className="text-2xl font-bold text-primary">
                {signals?.reorder_suggestions_count !== null && signals?.reorder_suggestions_count !== undefined
                  ? signals.reorder_suggestions_count
                  : "—"}
              </p>
              <p className="text-xs text-muted-foreground">
                {signals?.reorder_suggestions_count === null ? t("Admin.Dashboard.ownerOnly") : t("Admin.Dashboard.signalReorderSub")}
              </p>
            </div>
          </Link>
        </div>
      )}
    </div>
  );
}

export function LowStockAlert({ signals, lowStockSignals }: Omit<Props, "loading" | "failed">) {
  const { t } = useI18n();
  return (
    <div className="bg-card border border-amber-500/30 rounded-xl overflow-hidden">
      <div className="px-5 py-3 bg-amber-500/10 border-b border-amber-500/20 flex items-center gap-2">
        <AlertTriangle size={14} className="text-amber-500 shrink-0" />
        <h2 className="font-semibold text-sm text-amber-600">
          {t("Admin.Dashboard.lowStockAlert")} — {t("Admin.Dashboard.lowStockMessage").replace("{count}", String(signals?.low_stock_count ?? lowStockSignals.length))}
        </h2>
        <Link href="/admin/inventory?filter=low_stock" className="ml-auto text-xs text-amber-600 hover:underline shrink-0">
          {t("Admin.Dashboard.manage")}
        </Link>
      </div>
      <div className="divide-y divide-border">
        {lowStockSignals.slice(0, 10).map((item) => (
          <div key={item.variant_id} className="flex items-center gap-3 px-5 py-2.5 hover:bg-muted/20 transition">
            <span className="flex-1 text-sm truncate">
              {item.product_title ?? item.product_id}
              {item.variant_sku ? ` · ${item.variant_sku}` : ""}
            </span>
            <Link href={`/admin/products/${item.product_id}/edit`} className="text-xs text-primary hover:underline shrink-0">{t("Admin.Common.edit")}</Link>
            <span className={`text-sm font-bold shrink-0 w-20 text-right ${
              item.status === "out" || item.available_quantity <= 0 ? "text-red-500" : "text-amber-500"
            }`}>
              {item.available_quantity <= 0
                ? t("Admin.Dashboard.outOfStock")
                : t("Admin.Dashboard.stockLeft").replace("{count}", String(item.available_quantity))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
