import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import type { CounterFavorite } from "@workspace/api-client-react";
import { FAVORITES_MAX, favoritePrice } from "./useCounterFavorites";

interface Found { id: string; sku: string | null; product_translations: { lang_code: string; title: string }[] }
// The same name as in the section and the cart (counter-favorites.ts).
const titleOf = (p: Found) => p.product_translations.find((x) => x.lang_code === "az")?.title ?? p.product_translations[0]?.title ?? p.sku ?? "";

/** null: the request failed, which is not "nothing found". */
async function searchProducts(q: string): Promise<Found[] | null> {
  try {
    const res = await adminFetch(apiUrl(`/admin/products?pageSize=20&q=${encodeURIComponent(q)}`));
    return res.ok ? ((await res.json()) as { products: Found[] }).products : null;
  } catch {
    return null;
  }
}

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
  const [found, setFound] = useState<Found[] | null>(null);
  const [error, setError] = useState<"Admin.Counter.favoritesSaveFailed" | "Admin.Counter.lookupFailed" | null>(null);
  const [saving, setSaving] = useState(false);
  const seq = useRef(0); // an answer to an older text is dropped
  const search = useRef<HTMLInputElement>(null);
  const full = items.length >= FAVORITES_MAX;

  useEffect(() => {
    const id = ++seq.current;
    const q = query.trim();
    setFound(null);
    setError(null); // a new text takes away the message about the last one
    if (q.length < 2) return;
    const timer = setTimeout(async () => {
      const list = await searchProducts(q);
      if (id !== seq.current) return;
      setFound(list);
      setError(list ? null : "Admin.Counter.lookupFailed");
    }, 350);
    return () => clearTimeout(timer);
  }, [query]);

  const save = async (change: () => Promise<void>) => {
    setSaving(true);
    setError(null);
    try { await change(); } catch { setError("Admin.Counter.favoritesSaveFailed"); } finally { setSaving(false); }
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
            <Input ref={search} type="search" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Admin.Counter.favoritesFind")} aria-label={t("Admin.Counter.favoritesFind")} />
            {found?.length === 0 && <p role="status" className="py-2 text-sm text-muted-foreground">{t("Admin.Counter.notFound")}</p>}
            <ul>
              {(found ?? []).map((p) => items.some((f) => f.product_id === p.id) ? (
                <li key={p.id} className="flex min-h-12 items-center justify-between gap-3 text-sm text-muted-foreground">
                  <span className="min-w-0 truncate">{titleOf(p)}</span><span className="shrink-0 text-xs">{t("Admin.Counter.favoritesInList")}</span>
                </li>
              ) : (
                <li key={p.id}>
                  <button type="button" disabled={saving} onClick={() => void save(async () => { await onAdd(p.id); setQuery(""); search.current?.focus(); })}
                    className="flex min-h-12 w-full items-center gap-3 rounded-[10px] text-left text-sm text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="min-w-0 truncate font-medium">{titleOf(p)}</span>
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
