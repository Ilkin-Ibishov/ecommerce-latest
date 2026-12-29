import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { formatAzn } from "@/lib/format-money";
import { Money } from "@/components/ui/money";
import { Skeleton } from "@/components/ui/skeleton";
import type { MoneySummary } from "@/components/admin/money/money-api";

const TILE = "bg-background px-4 max-sm:px-0 first:pl-0 md:px-5";

export type SalesChange = { dir: "up" | "down" | "flat"; pct: number };

/** Today against yesterday, in whole percent. Null when yesterday had no sales (no % to show). */
export function salesChange(today: number, yesterday: number): SalesChange | null {
  if (!(yesterday > 0)) return null;
  const dir = today === yesterday ? "flat" : today > yesterday ? "up" : "down";
  return { dir, pct: Math.round(((today - yesterday) / yesterday) * 100) };
}

/** The few money-summary fields the tiles read; a full MoneySummary fits. */
export type DaySales = {
  revenue: number;
  till: Pick<MoneySummary["till"], "sales">;
  online: Pick<MoneySummary["online"], "orders">;
};

/** Sales count for a day: till sales plus online orders. */
export function salesCount(summary: DaySales): number {
  return summary.till.sales + summary.online.orders;
}

interface TodayTilesProps {
  today: DaySales | null;
  yesterday: DaySales | null;
  loading: boolean;
  failed: boolean;
  lowStockCount: number | null;
}

/** Three numbers for the top of Bu gün: sales today, the sales count, and products low on stock. */
export function TodayTiles({ today, yesterday, loading, failed, lowStockCount }: TodayTilesProps) {
  const { t } = useI18n();
  const showSkeleton = useDelayedFlag(loading);

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-px border-y border-border bg-border sm:grid-cols-3" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn(TILE, "flex min-h-[116px] flex-col gap-1.5 py-4")}>
            {showSkeleton && (
              <>
                <Skeleton className="my-1 h-3 w-20 rounded-md" />
                <Skeleton className="my-0.5 h-7 w-28 rounded-md" />
                <Skeleton className="my-1 h-3 w-24 rounded-md" />
              </>
            )}
          </div>
        ))}
      </div>
    );
  }

  const ok = !failed && today != null && yesterday != null;
  const change = ok ? salesChange(today.revenue, yesterday.revenue) : null;
  const label = "text-[13px] leading-5 text-muted-foreground";
  const value = "text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink tabular";
  const sub = "min-h-5 text-[13px] leading-5 text-muted-foreground";

  return (
    <div className="grid grid-cols-1 gap-px border-y border-border bg-border sm:grid-cols-3">
      <div className={cn(TILE, "flex min-h-[116px] flex-col gap-1.5 py-4")}>
        <p className={label}>{t("Admin.Dashboard.tileSalesToday")}</p>
        <p className={value}>{ok ? <Money value={today.revenue} /> : "—"}</p>
        <p className={sub}>
          {change && (
            <span className={cn("mr-2 font-medium", change.dir === "down" ? "text-destructive" : change.dir === "up" ? "text-success" : undefined)}>
              {change.dir === "up" ? "▲ " : change.dir === "down" ? "▼ " : ""}
              {Math.abs(change.pct)}%
            </span>
          )}
          {ok && t("Admin.Dashboard.tileYesterday").replace("{amount}", formatAzn(yesterday.revenue))}
        </p>
      </div>

      <div className={cn(TILE, "flex min-h-[116px] flex-col gap-1.5 py-4")}>
        <p className={label}>{t("Admin.Dashboard.tileSalesCount")}</p>
        <p className={value}>{ok ? salesCount(today) : "—"}</p>
        <p className={sub}>
          {ok && t("Admin.Dashboard.tileSalesSplit").replace("{till}", String(today.till.sales)).replace("{online}", String(today.online.orders))}
        </p>
      </div>

      <Link href="/admin/inventory?filter=low_stock" className={cn(TILE, "flex min-h-[116px] flex-col gap-1.5 py-4 transition-colors hover:bg-muted")}>
        <span className={label}>{t("Admin.Dashboard.tileLowStock")}</span>
        <span className={value}>{lowStockCount ?? "—"}</span>
      </Link>
    </div>
  );
}
