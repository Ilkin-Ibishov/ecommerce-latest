import { Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { CounterFavorite } from "@workspace/api-client-react";
import { favoritePrice } from "./useCounterFavorites";

const CHIP = "d-press inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-input bg-background pl-3 pr-4 text-sm text-ink "
  + "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

/**
 * #943 A4: on a phone the store's favourites are "+" buttons in one row above the receipt, on every sale, so they
 * never sit inside the receipt looking like lines already sold.
 */
export function FavoriteChips({ items, canEdit, disabled, onPick, onEdit }: {
  items: CounterFavorite[] | null;
  canEdit: boolean;
  disabled: boolean;
  onPick: (productId: string) => void;
  onEdit: () => void;
}) {
  const { t } = useI18n();
  if (!items || items.length === 0) return null;
  return (
    <section aria-label={t("Admin.Counter.favoritesTitle")} className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map((f) => (
        // preventDefault keeps focus in the search box, so a phone's keyboard stays as it is.
        <button key={f.product_id} type="button" disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(f.product_id)} className={CHIP}>
          <Plus className="size-4 text-muted-foreground" aria-hidden />
          <span className="max-w-40 truncate">{f.title}</span>
          <span className="tabular font-semibold">{favoritePrice(f)}</span>
        </button>
      ))}
      {canEdit && (
        <button type="button" disabled={disabled} onClick={onEdit} aria-label={t("Admin.Counter.favoritesEditLabel")}
          className="inline-flex min-h-11 shrink-0 items-center rounded-full px-2 text-sm font-medium text-ink underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
          {t("Admin.Counter.favoritesEdit")}
        </button>
      )}
    </section>
  );
}
