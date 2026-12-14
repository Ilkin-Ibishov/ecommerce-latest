import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { CornerDownLeft, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { NAV_GROUPS, visibleNavItems } from "./nav";
import { visibleQuickActions } from "./nav-actions";
import { fuzzyScore } from "./fuzzy";
import { PaletteRow, type PaletteEntry } from "./PaletteRow";

/**
 * Ctrl/⌘K quick jump: type a few letters of any menu item or quick action the role can open,
 * move with ↑/↓, open with Enter. It only navigates, it never acts. Radix Dialog gives the focus
 * trap, Escape and the scroll lock; the list follows the ARIA combobox + listbox pattern.
 */
export function CommandPalette({ open, onOpenChange, userRole }: { open: boolean; onOpenChange: (open: boolean) => void; userRole: string | null }) {
  const { t } = useI18n();
  const [, setLocation] = useLocation();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const baseId = useId();

  const all = useMemo<PaletteEntry[]>(() => {
    const groupLabel = new Map(NAV_GROUPS.map((g) => [g.id, g.labelKey ? t(g.labelKey) : ""]));
    const pages = visibleNavItems(userRole).map((i) => ({
      id: `page:${i.href}`, kind: "page" as const, href: i.href, icon: i.icon,
      label: t(i.labelKey), hint: groupLabel.get(i.group) ?? "",
    }));
    const actions = visibleQuickActions(userRole).map((a) => ({
      id: `act:${a.id}`, kind: "action" as const, href: a.href, icon: a.icon,
      label: t(a.titleKey), hint: t(a.subKey),
    }));
    return [...actions, ...pages];
  }, [t, userRole]);

  const results = useMemo(() => {
    if (!query.trim()) return all;
    return all
      .map((e) => {
        const main = fuzzyScore(query, e.label);
        const side = fuzzyScore(query, e.hint);
        const score = main ?? (side !== null ? side / 4 : null);
        return { e, score };
      })
      .filter((r): r is { e: PaletteEntry; score: number } => r.score !== null)
      .sort((a, b) => b.score - a.score)
      .map((r) => r.e);
  }, [all, query]);

  useEffect(() => setActiveIndex(0), [query]);
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex]);

  const go = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    onOpenChange(false);
    setLocation(entry.href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const n = results.length;
    if (e.key === "ArrowDown" && n) { e.preventDefault(); setActiveIndex((i) => (i + 1) % n); }
    else if (e.key === "ArrowUp" && n) { e.preventDefault(); setActiveIndex((i) => (i - 1 + n) % n); }
    else if (e.key === "Home" && n) { e.preventDefault(); setActiveIndex(0); }
    else if (e.key === "End" && n) { e.preventDefault(); setActiveIndex(n - 1); }
    else if (e.key === "Enter") { e.preventDefault(); go(results[activeIndex]); }
  };

  const listId = `${baseId}-list`;
  const optionId = (i: number) => `${baseId}-opt-${i}`;
  const showGroups = !query.trim();

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/30 animate-[d-fade_220ms_var(--d-ease)_both] motion-reduce:animate-none" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[max(1rem,12vh)] z-50 flex max-h-[min(560px,80dvh)] w-[calc(100%-2rem)] max-w-[560px] -translate-x-1/2 flex-col overflow-hidden rounded-2xl bg-card text-ink shadow-xl outline-none"
        >
          <div className="flex flex-col animate-[d-rise_220ms_var(--d-ease)_both] motion-reduce:animate-none">
            <DialogPrimitive.Title className="sr-only">{t("Admin.Shell.paletteTitle")}</DialogPrimitive.Title>
            <div className="flex items-center gap-3 border-b border-border px-4">
              <Search size={18} strokeWidth={1.8} aria-hidden="true" className="shrink-0 text-muted-foreground" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={results.length ? optionId(activeIndex) : undefined}
                aria-label={t("Admin.Shell.paletteTitle")}
                placeholder={t("Admin.Shell.palettePlaceholder")}
                className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
              />
            </div>
            <ul ref={listRef} id={listId} role="listbox" aria-label={t("Admin.Shell.paletteTitle")} className="max-h-[min(420px,60dvh)] overflow-y-auto overscroll-contain p-2">
              {results.length === 0 && (
                <li role="presentation" className="px-3 py-10 text-center text-sm text-muted-foreground">{t("Admin.Shell.paletteEmpty")}</li>
              )}
              {results.map((entry, i) => (
                <PaletteRow
                  key={entry.id}
                  entry={entry}
                  id={optionId(i)}
                  index={i}
                  active={i === activeIndex}
                  heading={showGroups && (i === 0 || results[i - 1].kind !== entry.kind)
                    ? t(entry.kind === "action" ? "Admin.Shell.paletteActions" : "Admin.Shell.palettePages")
                    : null}
                  onHover={() => setActiveIndex(i)}
                  onPick={() => go(entry)}
                />
              ))}
            </ul>
            <div className={cn("hidden items-center gap-4 border-t border-border px-4 py-2.5 text-xs text-muted-foreground md:flex")}>
              <span className="inline-flex items-center gap-1.5"><kbd className="font-sans">↑↓</kbd>{t("Admin.Shell.paletteMove")}</span>
              <span className="inline-flex items-center gap-1.5"><CornerDownLeft size={12} aria-hidden="true" />{t("Admin.Shell.paletteOpen")}</span>
              <span className="inline-flex items-center gap-1.5"><kbd className="font-sans">{t("Admin.Shell.keyEsc")}</kbd>{t("Admin.Shell.paletteClose")}</span>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
