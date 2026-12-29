import { Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { CounterFavorite } from "@workspace/api-client-react";
import { favoritePrice } from "./useCounterFavorites";

const TEXT_BUTTON = "d-press inline-flex items-center gap-2 rounded-[8px] px-2 text-[13px] font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const ITEM = "d-press flex min-h-12 w-full items-center justify-between gap-4 rounded-[10px] px-3 text-left text-[15px] text-ink "
  + "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-muted disabled:opacity-50";

// The store's favourites inside the till's empty receipt (#578, TILL-1): name and price, one tap adds the product. Once
// the receipt has a line they are in the left menu only.
export function FavoritesRow({ items, canEdit, disabled, onPick, onEdit }: {
  items: CounterFavorite[] | null;
  canEdit: boolean;
  disabled: boolean;
  onPick: (productId: string) => void;
  onEdit: () => void;
}) {
  const { t } = useI18n();
  if (!items) return null;
  if (items.length === 0) {
    if (!canEdit) return null;
    return (
      <button type="button" disabled={disabled} onClick={onEdit} className={`${TEXT_BUTTON} -ml-2 min-h-11 text-muted-foreground md:min-h-9`}>
        <Plus className="size-4" aria-hidden /> {t("Admin.Counter.favoritesAddFirst")}
      </button>
    );
  }
  return (
    <section aria-labelledby="till-favorites" className="pb-2 pt-3">
      <div className="flex min-h-9 items-center justify-between">
        <h3 id="till-favorites" className="text-[13px] font-medium text-muted-foreground">{t("Admin.Counter.favoritesTitle")}</h3>
        {canEdit && (
          <button type="button" disabled={disabled} onClick={onEdit} aria-label={t("Admin.Counter.favoritesEditLabel")}
            className={`${TEXT_BUTTON} -mr-2 min-h-11 text-ink md:min-h-9`}>
            {t("Admin.Counter.favoritesEdit")}
          </button>
        )}
      </div>
      <ul className="-mx-3">
        {items.map((f) => (
          <li key={f.product_id}>
            {/* preventDefault keeps focus in the search box, so the next scan lands there and a phone's keyboard stays as it is. */}
            <button type="button" disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(f.product_id)} className={ITEM}>
              <span className="min-w-0 truncate">{f.title}</span>
              <span className="tabular shrink-0 font-semibold">{favoritePrice(f)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
