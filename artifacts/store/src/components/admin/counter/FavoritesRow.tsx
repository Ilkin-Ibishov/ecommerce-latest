import { Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { CounterFavorite } from "@workspace/api-client-react";
import { favoritePrice } from "./useCounterFavorites";

const TEXT_BUTTON = "d-press inline-flex items-center gap-2 rounded-[8px] px-2 text-[13px] font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
// Phone: plain rows, all five in view. From tablet up: pills that wrap.
const ITEM = "flex min-h-11 w-full items-center justify-between gap-3 border-b border-border text-left text-[15px] text-ink disabled:opacity-50 "
  + "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-muted "
  + "d-press md:min-h-10 md:w-auto md:max-w-full md:justify-start md:gap-2 md:rounded-full md:border md:border-input md:bg-background md:px-4 md:text-sm md:hover:border-foreground/40";

// The store's favourites under the till's search box (#578): name and price, one tap adds the product.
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
    <section aria-labelledby="till-favorites">
      <div className="flex min-h-8 items-center justify-between max-md:border-b max-md:border-border">
        <h2 id="till-favorites" className="text-[13px] font-medium text-muted-foreground">{t("Admin.Counter.favoritesTitle")}</h2>
        {canEdit && (
          <button type="button" disabled={disabled} onClick={onEdit} aria-label={t("Admin.Counter.favoritesEditLabel")}
            className={`${TEXT_BUTTON} -mr-2 min-h-11 text-ink md:min-h-8`}>
            {t("Admin.Counter.favoritesEdit")}
          </button>
        )}
      </div>
      <ul className="flex flex-col md:mt-2 md:flex-row md:flex-wrap md:gap-2">
        {items.map((f) => (
          <li key={f.product_id} className="md:max-w-full">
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
