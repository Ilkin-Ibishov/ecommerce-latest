import type { AdminAccess } from "@/lib/admin-access";
import { Link } from "wouter";
import { Menu, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { activeRouteFor } from "./modules";
import { mobileTabs, type MobileTab } from "./nav-actions";

const TAB = "relative flex h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-xs outline-none transition-colors duration-(--d-touch) ease-d focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Phone bottom bar: two tabs, the "+" button in the middle, one tab and "More". "More" opens the
 * full menu sheet (it owns the sheet's focus return), "+" opens the quick-action sheet.
 */
export function AdminBottomNav({
  access,
  location,
  menuButtonRef,
  menuOpen,
  onOpenMenu,
  onOpenPlus,
}: {
  access: AdminAccess;
  location: string;
  menuButtonRef: React.RefObject<HTMLButtonElement | null>;
  menuOpen: boolean;
  onOpenMenu: () => void;
  onOpenPlus: () => void;
}) {
  const { t } = useI18n();
  const [left, middle, right] = mobileTabs(access);
  const active = activeRouteFor(location, access)?.module.key;

  const tab = (item: MobileTab | undefined) => {
    if (!item) return <span aria-hidden="true" />;
    const on = item.moduleKey === active;
    const Icon = item.icon;
    return (
      <Link
        href={item.href}
        aria-current={on ? "page" : undefined}
        className={cn(TAB, on ? "font-semibold text-ink" : "font-medium text-muted-foreground")}
      >
        <Icon size={24} strokeWidth={on ? 2 : 1.8} aria-hidden="true" />
        <span className="max-w-full truncate px-0.5">{t(item.labelKey)}</span>
        <span
          aria-hidden="true"
          className={cn(
            "absolute top-0 h-0.5 w-6 rounded-full bg-foreground transition-[opacity,transform] duration-(--d-change) ease-d motion-reduce:transition-none",
            on ? "scale-x-100 opacity-100" : "scale-x-0 opacity-0",
          )}
        />
      </Link>
    );
  };

  return (
    <nav
      aria-label={t("Admin.Shell.mainMenu")}
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-center border-t border-border bg-card/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 backdrop-blur supports-[backdrop-filter]:bg-card/85 md:hidden"
    >
      {tab(left)}
      {tab(middle)}
      <button
        type="button"
        onClick={onOpenPlus}
        aria-haspopup="dialog"
        aria-label={t("Admin.Shell.plusAria")}
        className="d-press -mt-5 flex size-14 items-center justify-center justify-self-center rounded-[18px] bg-foreground text-background shadow-[0_8px_20px_-6px_hsl(var(--foreground)/0.4)] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <Plus size={26} strokeWidth={2.2} aria-hidden="true" />
      </button>
      {tab(right)}
      <button
        ref={menuButtonRef}
        type="button"
        onClick={onOpenMenu}
        aria-label={t("Admin.Layout.openMenu")}
        aria-expanded={menuOpen}
        aria-controls="admin-sidebar"
        className={cn(TAB, menuOpen ? "font-semibold text-ink" : "font-medium text-muted-foreground")}
      >
        <Menu size={24} strokeWidth={1.8} aria-hidden="true" />
        <span aria-hidden="true">{t("Admin.Shell.more")}</span>
      </button>
    </nav>
  );
}
