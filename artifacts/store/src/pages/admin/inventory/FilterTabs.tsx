import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { dChip } from "@/components/admin/stock-ui/d-styles";
import type { Filter } from "./types";

interface Props {
  filters: { key: Filter; label: string }[];
  filter: Filter;
  setFilter: (f: Filter) => void;
  loading: boolean;
  counts: Record<Filter, number>;
  notSellingDays: number | null;
  setNotSellingDays: (d: number) => void;
  deadStockLoading: boolean;
}

const WARN: ReadonlyArray<Filter> = ["out_of_stock", "low_stock", "deficit"];

/** Stock filter chips (ink when chosen) and, for "not selling", the day-window chips. */
export function FilterTabs({
  filters, filter, setFilter, loading, counts, notSellingDays, setNotSellingDays, deadStockLoading,
}: Props) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <div
        role="group"
        aria-label={t("Admin.StockUi.inventory.filterLabel")}
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {filters.map(({ key, label }) => {
          const selected = filter === key;
          const warn = WARN.includes(key) && counts[key] > 0;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              onClick={() => setFilter(key)}
              className={cn(dChip(selected), "min-h-11 md:min-h-9")}
            >
              {label}
              {!loading && (
                <span
                  className={cn(
                    "tabular-nums text-xs",
                    selected ? "opacity-70" : warn ? "font-semibold text-warning" : "text-muted-foreground",
                  )}
                >
                  {counts[key]}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {filter === "not_selling" && (
        <div className="d-fade flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-muted-foreground">{t("Admin.Inventory.windowDays")}</span>
          {[30, 60, 90, 180].map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={notSellingDays === d}
              onClick={() => setNotSellingDays(d)}
              className={cn(dChip(notSellingDays === d), "min-h-11 md:min-h-8 text-[13px]")}
            >
              {t(`Admin.Inventory.days${d}`)}
            </button>
          ))}
          {deadStockLoading && (
            <span className="text-xs text-muted-foreground motion-safe:animate-pulse">{t("Common.loading")}</span>
          )}
        </div>
      )}
    </div>
  );
}
