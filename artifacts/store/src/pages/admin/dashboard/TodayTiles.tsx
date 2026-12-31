import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { formatAzn } from "@/lib/format-money";
import { Money } from "@/components/ui/money";
import { Skeleton } from "@/components/ui/skeleton";
import type { MoneySummary } from "@/components/admin/money/money-api";

/**
 * The tiles' grid and each tile's box, shared by the loaded tiles and their skeleton so both keep one height
 * (no layout shift). On a phone today's sales spans the row and the two counts share the row under it,
 * split by the hairline; from 640 px the three sit in one row.
 */
const GRID = "grid grid-cols-2 gap-px border-y border-border bg-border sm:grid-cols-3";
const TILE = "flex min-h-[104px] flex-col gap-1 bg-background py-3 first:pl-0 sm:min-h-[116px] sm:gap-1.5 sm:px-4 sm:py-4 md:px-5";
/** Per tile, phone only: the first spans both columns, the third sits right of the hairline. */
const TILE_PLACE = ["max-sm:col-span-2", "max-sm:pr-3", "max-sm:pl-4"] as const;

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
      <div className={GRID} aria-hidden="true">
        {TILE_PLACE.map((place, i) => (
          <div key={i} className={cn(TILE, place)}>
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
    <div className={GRID}>
      <div className={cn(TILE, TILE_PLACE[0])}>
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

      <div className={cn(TILE, TILE_PLACE[1])}>
        <p className={label}>{t("Admin.Dashboard.tileSalesCount")}</p>
        <p className={value}>{ok ? salesCount(today) : "—"}</p>
        <p className={sub}>
          {ok && t("Admin.Dashboard.tileSalesSplit").replace("{till}", String(today.till.sales)).replace("{online}", String(today.online.orders))}
        </p>
      </div>

      <Link href="/admin/inventory?filter=low_stock" className={cn(TILE, TILE_PLACE[2], "transition-colors hover:bg-muted")}>
        <span className={label}>{t("Admin.Dashboard.tileLowStock")}</span>
        <span className={value}>{lowStockCount ?? "—"}</span>
      </Link>
    </div>
  );
}
