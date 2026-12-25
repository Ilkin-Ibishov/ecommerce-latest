import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useProductLookup } from "@/lib/hooks/useProductLookup";
import { useI18n } from "@/lib/i18n/context";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import type { CounterFavorite, CounterLookupItem } from "@workspace/api-client-react";
import { FAVORITES_MAX, favoritePrice } from "./useCounterFavorites";

/** The search answers with variants; a favourite is a product, so each product stands once, by its first match. */
const productsOf = (variants: CounterLookupItem[]) =>
  variants.filter((v, i) => variants.findIndex((x) => x.product_id === v.product_id) === i);

// Edit the favourites (#578). Every add and remove is saved at once; there is no Save button.
export function FavoritesDialog({ items, onAdd, onRemove, onClose, onClosed }: {
  items: CounterFavorite[];
  onAdd: (productId: string) => Promise<void>;
  onRemove: (productId: string) => Promise<void>;
  onClose: () => void;
  onClosed: () => void; // the dialog is gone: the page puts focus back in the search box
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const lookup = useProductLookup();
  const found = lookup.searching ? [] : productsOf(lookup.items);
  const [saveFailed, setSaveFailed] = useState(false);
  const error = saveFailed ? "Admin.Counter.favoritesSaveFailed" : lookup.miss?.kind === "failed" ? "Admin.Counter.lookupFailed" : null;
  const [saving, setSaving] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const full = items.length >= FAVORITES_MAX;

  const changeQuery = (text: string) => {
    setQuery(text);
    lookup.type(text);
    setSaveFailed(false); // a new text takes away the message about the last one
  };

  const save = async (change: () => Promise<void>) => {
    setSaving(true);
    setSaveFailed(false);
    try { await change(); } catch { setSaveFailed(true); } finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        // Left alone, focus opens on the first remove button, and the Enter of a scan would press it.
        onOpenAutoFocus={(e) => { e.preventDefault(); (search.current ?? (e.target as HTMLElement)).focus(); }}
        onCloseAutoFocus={(e) => { e.preventDefault(); onClosed(); }}
      >
        <DialogHeader className="text-left">
          <DialogTitle>{t("Admin.Counter.favoritesTitle")}</DialogTitle>
          <DialogDescription>{t("Admin.Counter.favoritesHint")}</DialogDescription>
        </DialogHeader>
        {error && <Notice tone="danger">{t(error)}</Notice>}
        {items.length === 0 ? <p className="text-sm text-muted-foreground">{t("Admin.Counter.favoritesNone")}</p> : (
          <ul className="border-t border-border">
            {items.map((f) => (
              <li key={f.product_id} className="flex min-h-12 items-center gap-3 border-b border-border text-sm">
                <span className="min-w-0 flex-1 truncate font-medium text-ink">{f.title}</span>
                <span className="tabular shrink-0 text-muted-foreground">{favoritePrice(f)}</span>
                <button type="button" disabled={saving} onClick={() => void save(() => onRemove(f.product_id))}
                  aria-label={t("Admin.Counter.favoritesRemove").replace("{product}", f.title)}
                  className={dButtonVariants({ variant: "quietDanger", size: "iconBare", className: "-mr-3" })}><Trash2 className="size-4" aria-hidden /></button>
              </li>
            ))}
          </ul>
        )}
        {full ? <Notice tone="info">{t("Admin.Counter.favoritesFull").replace("{max}", String(FAVORITES_MAX))}</Notice> : (
          <div className="space-y-2">
            <Input ref={search} type="search" autoComplete="off" value={query} onChange={(e) => changeQuery(e.target.value)}
              placeholder={t("Admin.Counter.favoritesFind")} aria-label={t("Admin.Counter.favoritesFind")} />
            {lookup.miss?.kind === "notFound" && <p role="status" className="py-2 text-sm text-muted-foreground">{t("Admin.Counter.notFound")}</p>}
            <ul>
              {found.map((p) => items.some((f) => f.product_id === p.product_id) ? (
                <li key={p.product_id} className="flex min-h-12 items-center justify-between gap-3 text-sm text-muted-foreground">
                  <span className="min-w-0 truncate">{p.title}</span><span className="shrink-0 text-xs">{t("Admin.Counter.favoritesInList")}</span>
                </li>
              ) : (
                <li key={p.product_id}>
                  <button type="button" disabled={saving} onClick={() => void save(async () => { await onAdd(p.product_id); changeQuery(""); search.current?.focus(); })}
                    className="flex min-h-12 w-full items-center gap-3 rounded-[10px] text-left text-sm text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="min-w-0 truncate font-medium">{p.title}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{p.sku}</span>
                    <Plus className="size-[18px] shrink-0" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
