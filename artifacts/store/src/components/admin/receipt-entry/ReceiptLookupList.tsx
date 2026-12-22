import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { cn } from "@/lib/utils";
import type { EntryProduct } from "./types";

export const optionId = (listId: string, index: number) => `${listId}-${index}`;

/**
 * The matches under a receipt's search box. The box keeps the focus: arrows move the highlight, so the rows are
 * options, not Tab stops. The SKU always shows, because two variants can share everything else.
 */
export function ReceiptLookupList({ id, items, active, stale, onPick }: {
  id: string;
  items: EntryProduct[];
  active: number;
  /** The matches belong to an older text: they stay in view but cannot be chosen. */
  stale: boolean;
  onPick: (item: EntryProduct) => void;
}) {
  const { t } = useI18n();
  const box = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (active >= 0) box.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [active, items]);

  return (
    <div
      inert={stale}
      // Keeps the focus, and a phone's keyboard, in the search box when a row is tapped.
      onMouseDown={(e) => e.preventDefault()}
      className={cn("rounded-lg border border-border bg-background", stale && "opacity-50")}
    >
      <ul ref={box} id={id} role="listbox" aria-label={t("Admin.Receipts.item")} className="max-h-80 overflow-y-auto overscroll-contain p-1">
        {items.map((item, index) => {
          const options = item.options.map((o) => o.value).filter(Boolean).join(" · ");
          return (
            <li
              key={item.variant_id}
              id={optionId(id, index)}
              role="option"
              aria-selected={index === active}
              onClick={() => onPick(item)}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-3 rounded-md border-l-4 border-transparent px-2 py-1.5 hover:bg-muted",
                index === active && "border-primary bg-muted",
              )}
            >
              {item.image
                ? <img src={item.image} alt="" className="size-9 shrink-0 rounded border border-border object-cover" />
                : <div className="size-9 shrink-0 rounded bg-muted" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                <p className="break-words text-sm text-foreground">
                  {options && <span>{options} · </span>}
                  <span className="font-mono">{item.sku || "—"}</span>
                </p>
              </div>
              <div className="shrink-0 text-right text-xs text-muted-foreground">
                <p>{t("Admin.Receipts.onHand").replace("{count}", String(item.on_hand))}</p>
                <p className="tabular">{t("Admin.Receipts.salePrice").replace("{price}", formatAzn(item.price))}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="hidden border-t border-border px-3 py-1.5 text-xs text-muted-foreground sm:block">{t("Admin.Receipts.keysHint")}</p>
    </div>
  );
}
