import { optionLabel, type LookupItem } from "./types";
import { useI18n } from "@/lib/i18n/context";

// The rows of a lookup result: the picker dialog and the list under the till's search box.
export function LookupItemList({ items, onPick }: { items: LookupItem[]; onPick: (item: LookupItem) => void }) {
  const { t } = useI18n();
  return (
    <ul className="space-y-2">
      {items.map((item) => {
        const options = optionLabel(item.options);
        const primary = options ? `${item.title} · ${options}` : item.title;
        return (
          <li key={item.variant_id}>
            <button
              type="button"
              onClick={() => onPick(item)}
              className="d-press flex min-h-16 w-full items-center gap-3 rounded-[12px] border border-border p-3 text-left hover:border-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {item.image
                ? <img src={item.image} alt="" className="h-12 w-12 rounded-[8px] object-cover" />
                : <div className="h-12 w-12 rounded-[8px] bg-muted" />}
              <div className="min-w-0 flex-1">
                <p className="text-lg font-semibold text-ink">{primary}</p>
                {item.sku && <p className="truncate text-sm text-muted-foreground">{item.sku}</p>}
              </div>
              <div className="text-right">
                <p className="tabular font-semibold text-ink">{item.price.toFixed(2)} AZN</p>
                <p className={`text-xs ${item.available === null || item.available > 0 ? "text-muted-foreground" : "text-destructive"}`}>
                  {item.available === null ? "—" : t("Admin.Counter.pickerAvailable").replace("{count}", String(item.available))}
                </p>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
