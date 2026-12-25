import { useEffect, useId, useRef, useState } from "react";
import { ChevronsUpDown, LogOut, User } from "lucide-react";
import { LocaleSwitcher } from "@/components/admin/LocaleSwitcher";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

interface AdminAccountMenuProps {
  displayName?: string | null;
  roleLabel: string;
  adminLocale: string;
  onChangeLocale: (locale: string) => void;
  onSignOut: () => void;
}

/** Returns the first letter of a person's name, or null for phone numbers / blank strings. */
function avatarLetter(displayName?: string | null): string | null {
  const trimmed = displayName?.trim();
  if (!trimmed) return null;
  const first = Array.from(trimmed)[0];
  return first && /\p{L}/u.test(first) ? first.toUpperCase() : null;
}

/**
 * Bottom-of-sidebar account menu. Keeps the role label in the shop header only, shows a compact
 * locale indicator on the trigger, and houses panel language + sign-out inside the popup menu.
 */
export function AdminAccountMenu({
  displayName,
  roleLabel,
  adminLocale,
  onChangeLocale,
  onSignOut,
}: AdminAccountMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const triggerId = useId();
  const label = displayName?.trim() || t("Admin.Shell.account");
  const letter = avatarLetter(displayName);

  useEffect(() => {
    if (!open) return;
    const closeIfOutside = (target: EventTarget | null) => {
      if (!rootRef.current?.contains(target as Node)) setOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => closeIfOutside(e.target);
    const onFocusIn = (e: FocusEvent) => closeIfOutside(e.target);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [open]);

  const getMenuItems = (): HTMLButtonElement[] =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);

  const focusItem = (target: "first" | "last" | number) => {
    const items = getMenuItems();
    if (items.length === 0) return;
    const index =
      target === "first" ? 0
      : target === "last" ? items.length - 1
      : ((target % items.length) + items.length) % items.length;
    items[index]?.focus();
  };

  const openAndFocus = (target: "first" | "last") => {
    setOpen(true);
    requestAnimationFrame(() => focusItem(target));
  };

  const onTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      openAndFocus("first");
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      openAndFocus("last");
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (e.key === "Tab") {
      setOpen(false);
      return;
    }
    const items = getMenuItems();
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      focusItem(currentIndex < 0 ? 0 : currentIndex + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusItem(currentIndex < 0 ? items.length - 1 : currentIndex - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusItem("first");
    } else if (e.key === "End") {
      e.preventDefault();
      focusItem("last");
    }
  };

  return (
    <div ref={rootRef} className="relative md:border-t md:border-border md:pt-2.5">
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={onTriggerKeyDown}
        className={cn(
          "d-press flex min-h-11 w-full items-center gap-2.5 rounded-2xl bg-card p-2 text-left outline-none transition-colors",
          "hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring md:min-h-10 md:rounded-[10px] md:bg-transparent md:px-2 md:py-1.5",
          open && "bg-muted",
        )}
      >
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-[13px] font-semibold text-ink">
          {letter ?? <User size={15} strokeWidth={1.9} />}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{label}</span>
        <span className="shrink-0 rounded-md bg-secondary px-1.5 py-0.5 text-[11px] font-semibold uppercase text-text-2">
          {adminLocale}
        </span>
        <ChevronsUpDown size={15} aria-hidden="true" className="shrink-0 text-muted-foreground" />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          onKeyDown={onMenuKeyDown}
          className="absolute inset-x-0 bottom-full z-50 mb-1.5 overflow-hidden rounded-xl border border-border bg-card p-1.5 shadow-lg"
        >
          <div className="px-2 py-1.5">
            {displayName?.trim() && (
              <p className="truncate text-sm font-medium text-ink">{displayName.trim()}</p>
            )}
            <p className="truncate text-xs text-muted-foreground">{roleLabel}</p>
          </div>
          <hr aria-hidden="true" className="my-1 border-border" />
          <div className="space-y-1.5 px-2 py-1.5">
            <span className="block text-[11px] font-medium text-muted-foreground">
              {t("Admin.Shell.panelLanguage")}
            </span>
            <LocaleSwitcher current={adminLocale} onChange={onChangeLocale} />
          </div>
          <hr aria-hidden="true" className="my-1 border-border" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm text-destructive-text outline-none transition-colors hover:bg-destructive/10 focus-visible:bg-destructive/10"
          >
            <LogOut size={16} aria-hidden="true" className="shrink-0" />
            <span>{t("Admin.Layout.signOut")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
