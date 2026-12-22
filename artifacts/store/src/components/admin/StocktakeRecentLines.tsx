import { useState } from "react";
import { Edit2, RotateCcw } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

// Count page stores a neutral location code; older lines may hold free text.
const LOCATION_KEYS: Record<string, string> = {
  shelf_a: "Admin.Stocktakes.loc_shelf_a",
  shelf_b: "Admin.Stocktakes.loc_shelf_b",
  store_room: "Admin.Stocktakes.loc_store_room",
  front: "Admin.Stocktakes.loc_front",
};

export interface StocktakeRecentLineItem {
  id: string;
  counter_id?: string;
  sku?: string | null;
  product_title?: string | null;
  location_note?: string | null;
  counted_quantity: number;
}

interface StocktakeRecentLinesProps<T extends StocktakeRecentLineItem = StocktakeRecentLineItem> {
  lines: T[];
  currentUserId?: string | null;
  /** #541: stock.adjust edits every line; anyone else their own. */
  editsAll?: boolean;
  onFixTypo: (line: T) => void;
  onRecount: (line: T) => void;
}

export function StocktakeRecentLines<T extends StocktakeRecentLineItem>({
  lines,
  currentUserId,
  editsAll = false,
  onFixTypo,
  onRecount,
}: StocktakeRecentLinesProps<T>) {
  const { t } = useI18n();
  const [visibleCount, setVisibleCount] = useState(15);

  if (lines.length === 0) {
    return <div className="text-center py-8 text-xs text-muted-foreground">{t("Admin.Stocktakes.noItemsCounted")}</div>;
  }

  const visibleLines = lines.slice(0, visibleCount);

  return (
    <div className="space-y-2">
      {visibleLines.map((l) => {
        const canModify = editsAll || (Boolean(currentUserId) && l.counter_id === currentUserId);
        return (
          <div key={l.id} className="p-3 bg-card border border-border rounded-xl shadow-sm flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-foreground truncate">{l.product_title || l.sku}</div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="font-mono">{l.sku}</span>
                {l.location_note && <span className="bg-muted px-1.5 py-0.5 rounded text-[10px]">{l.location_note in LOCATION_KEYS ? t(LOCATION_KEYS[l.location_note]) : l.location_note}</span>}
              </div>
            </div>
            <div className="text-right flex items-center gap-3">
              <span className="text-base font-bold text-brand">{l.counted_quantity}</span>
              {canModify && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onFixTypo(l)}
                    title={t("Admin.Stocktakes.fixTypoTitle")}
                    aria-label={`${t("Admin.Stocktakes.fixTypo")} ${l.product_title || l.sku || l.id}`}
                    className="inline-flex items-center justify-center p-1.5 max-md:min-w-10 rounded-lg border border-input bg-background text-muted-foreground hover:text-foreground"
                  >
                    <Edit2 size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRecount(l)}
                    title={t("Admin.Stocktakes.recountTitle")}
                    aria-label={`${t("Admin.Stocktakes.recount")} ${l.product_title || l.sku || l.id}`}
                    className="inline-flex items-center justify-center p-1.5 max-md:min-w-10 rounded-lg border border-input bg-background text-muted-foreground hover:text-amber-500"
                  >
                    <RotateCcw size={14} />
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}
      {lines.length > visibleCount && (
        <div className="pt-1 text-center">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + 15)}
            className="px-4 py-1.5 rounded-lg border border-border text-xs font-medium text-muted-foreground hover:bg-muted transition"
          >
            {t("Admin.Stocktakes.showMore").replace("{shown}", String(visibleCount)).replace("{total}", String(lines.length))}
          </button>
        </div>
      )}
    </div>
  );
}
