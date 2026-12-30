import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import type { MenuEntry } from "./catalog-lists";

/** The visible name of a menu entry. */
export function useEntryTitle() {
  const { t } = useI18n();
  return (entry: MenuEntry) =>
    entry.kind === "favorites" ? t("Admin.Counter.favoritesTitle")
      : entry.kind === "none" ? t("Admin.Counter.catalogNoCategory")
      : entry.title;
}

const ITEM = "d-press shrink-0 whitespace-nowrap rounded-[10px] px-3 text-left text-sm min-h-11 "
  + "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50";

/**
 * The till's left menu (TILL-1): a column beside the receipt from desktop width, a strip under the search box that
 * scrolls sideways on smaller screens. Nothing is chosen when the page opens; the same entry again closes its list.
 * A press keeps the focus in the search box, so the next scan lands there (mousedown is prevented).
 */
export function CatalogMenu({ entries, openKey, listId, layout, disabled, onChoose }: {
  entries: MenuEntry[];
  openKey: string | null;
  listId: string;
  layout: "rail" | "strip";
  disabled: boolean;
  onChoose: (entry: MenuEntry) => void;
}) {
  const { t } = useI18n();
  const title = useEntryTitle();
  const strip = useRef<HTMLDivElement>(null);
  // On a phone the open entry is brought into view inside the strip, never the page.
  useEffect(() => {
    if (layout !== "strip" || !openKey) return;
    const el = Array.from(strip.current?.querySelectorAll<HTMLElement>("[data-entry]") ?? []).find((b) => b.dataset.entry === openKey);
    el?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [layout, openKey]);

  return (
    <div
      ref={strip}
      role="group"
      aria-label={t("Admin.Counter.catalogMenuLabel")}
      className={layout === "rail"
        ? "flex flex-col gap-0.5"
        : "-mx-4 flex gap-1 overflow-x-auto px-4 pr-12 [mask-image:linear-gradient(to_right,#000_calc(100%-48px),transparent)] md:-mx-6 md:pl-6 md:pr-12"}
    >
      {entries.map((entry, i) => {
        const on = entry.key === openKey;
        return (
          <button
            key={entry.key}
            type="button"
            data-entry={entry.key}
            title={layout === "rail" ? title(entry) : undefined}
            disabled={disabled}
            aria-expanded={on}
            aria-controls={on ? listId : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChoose(entry)}
            className={cn(ITEM,
              layout === "rail" && "w-full truncate",
              layout === "rail" && i === 1 && entries[0].kind === "favorites" && "mt-3",
              on ? "bg-muted font-semibold text-ink" : "text-foreground/80 hover:bg-muted/60")}
          >
            {title(entry)}
          </button>
        );
      })}
    </div>
  );
}
