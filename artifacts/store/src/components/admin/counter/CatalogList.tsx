import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { favoritePrice } from "./useCounterFavorites";
import { LIST_PAGE, rowNote, type ListRow } from "./catalog-lists";

const fmtCount = (n: number) => String(Number(n.toFixed(3)));

/**
 * An open list of the till's left menu (TILL-1). It lies over the receipt, so the receipt does not move and the total and
 * payment stay in view. One row per product: name, quantity or variants, price; a choice works as a scan and closes the
 * list. Long lists draw 50 rows and more as they are scrolled.
 */
export function CatalogList({ id, title, rows, disabled, onPick, onClose, editLabel, onEdit }: {
  id: string;
  title: string;
  rows: ListRow[];
  disabled: boolean;
  onPick: (productId: string) => void;
  onClose: () => void;
  /** The favourites list: the edit button, for whoever may change it. */
  editLabel?: string;
  onEdit?: () => void;
}) {
  const { t } = useI18n();
  const [shown, setShown] = useState(LIST_PAGE);
  const scroller = useRef<HTMLDivElement>(null);
  // Another list starts at its top with its first page.
  useEffect(() => {
    setShown(LIST_PAGE);
    scroller.current?.scrollTo?.({ top: 0 });
  }, [id, title]);

  const more = () => {
    const el = scroller.current;
    if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 96) setShown((n) => Math.min(n + LIST_PAGE, rows.length));
  };

  return (
    <section
      id={id}
      aria-label={title}
      className="d-fade absolute inset-x-0 top-0 z-20 flex max-h-[min(520px,70vh)] flex-col overflow-hidden rounded-2xl border border-input bg-card shadow-[0_16px_40px_rgba(17,19,24,0.14)]"
    >
      <div className="flex min-h-[52px] shrink-0 items-center gap-3 pl-5 pr-2">
        <h2 className="min-w-0 truncate text-base font-semibold text-ink">{title}</h2>
        {onEdit && editLabel && (
          <button type="button" disabled={disabled} onClick={onEdit}
            className="d-press min-h-11 rounded-[8px] px-2 text-[13px] font-medium text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9">
            {editLabel}
          </button>
        )}
        <span className="flex-1" />
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onClose} aria-label={t("Admin.Counter.catalogClose")}
          className="d-press flex size-11 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-10">
          <X className="size-5" aria-hidden />
        </button>
      </div>
      <div ref={scroller} onScroll={more} className="min-h-0 overflow-y-auto overscroll-contain px-2 pb-2">
        {rows.length === 0
          ? <p role="status" className="px-3 pb-4 pt-1 text-sm text-muted-foreground">{t("Admin.Counter.catalogEmpty")}</p>
          : (
            <ul>
              {rows.slice(0, shown).map((row) => {
                const note = rowNote(row);
                return (
                  <li key={row.product_id}>
                    {/* preventDefault keeps focus in the search box, so the next scan lands there. */}
                    <button type="button" disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(row.product_id)}
                      className="d-press flex min-h-12 w-full items-center gap-4 rounded-[10px] px-3 py-1.5 text-left text-[15px] text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                      <span className="min-w-0 flex-1">{row.title}</span>
                      {note && (
                        <span className={cn("shrink-0 text-[13px]", note.kind === "stock" && note.count <= 0 ? "text-destructive" : "text-muted-foreground")}>
                          {note.kind === "variants"
                            ? t("Admin.Counter.catalogVariants").replace("{count}", String(note.count))
                            : t("Admin.Counter.pickerAvailable").replace("{count}", fmtCount(note.count))}
                        </span>
                      )}
                      <span className="tabular min-w-16 shrink-0 text-right font-semibold">{favoritePrice(row)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
      </div>
    </section>
  );
}
