import { useI18n } from "@/lib/i18n/context";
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

export function FilterTabs({
  filters, filter, setFilter, loading, counts, notSellingDays, setNotSellingDays, deadStockLoading,
}: Props) {
  const { t } = useI18n();
  return (
    <div className="flex gap-2 flex-wrap items-center">
      {filters.map(({ key, label }) => (
        <button
          key={key}
          onClick={() => setFilter(key)}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
            filter === key
              ? "bg-primary text-primary-foreground"
              : "bg-muted/50 text-muted-foreground hover:bg-muted"
          }`}
        >
          {label}
          {!loading && (
            <span className="ml-1.5 opacity-70">({counts[key]})</span>
          )}
        </button>
      ))}

      {filter === "not_selling" && (
        <div className="flex items-center gap-1.5 bg-muted/40 p-1 rounded-lg border border-border/50 ml-auto">
          <span className="text-xs text-muted-foreground px-1">{t("Admin.Inventory.windowDays")}</span>
          {[30, 60, 90, 180].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setNotSellingDays(d)}
              className={`px-2 py-0.5 text-xs font-semibold rounded transition ${
                notSellingDays === d
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t(`Admin.Inventory.days${d}`)}
            </button>
          ))}
          {deadStockLoading && <span className="text-[11px] text-muted-foreground animate-pulse ml-1">{t("Common.loading")}</span>}
        </div>
      )}
    </div>
  );
}
