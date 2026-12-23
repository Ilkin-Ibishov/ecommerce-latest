import { ChevronRight, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { BrandMark } from "./BrandMark";
import { NotificationBell } from "./NotificationBell";
import { ShortcutHint } from "./ShortcutHint";
import { activeRoute } from "./modules";

/**
 * Top bar. Phone: the shop's mark and name, search and the bell. Tablet and desktop: where you
 * are (section › page) and the search launcher that opens the command palette (Ctrl/⌘K).
 */
export function AdminTopBar({
  storeName,
  logoUrl,
  location,
  inboxCount,
  menuHidden = false,
  onToggleMenu,
  menuToggleRef,
  onOpenSearch,
}: {
  storeName: string;
  logoUrl?: string | null;
  location: string;
  inboxCount: number;
  menuHidden?: boolean;
  onToggleMenu?: () => void;
  menuToggleRef?: React.RefObject<HTMLButtonElement | null>;
  onOpenSearch: () => void;
}) {
  const { t } = useI18n();
  const route = activeRoute(location);
  const tabKey = route && route.tab.labelKey !== route.module.labelKey ? route.tab.labelKey : null;
  const toggleLabel = t(menuHidden ? "Admin.Layout.showMenu" : "Admin.Layout.hideMenu");

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background/90 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:gap-4 md:px-6 lg:px-8">
      {onToggleMenu && (
        <button
          ref={menuToggleRef}
          type="button"
          onClick={onToggleMenu}
          aria-label={toggleLabel}
          aria-controls="admin-sidebar"
          aria-expanded={!menuHidden}
          title={toggleLabel}
          className="d-press hidden size-11 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground outline-none hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring md:flex"
        >
          {menuHidden
            ? <PanelLeftOpen size={18} strokeWidth={1.8} aria-hidden="true" />
            : <PanelLeftClose size={18} strokeWidth={1.8} aria-hidden="true" />}
        </button>
      )}
      {/* Phone: shop */}
      <span className="flex min-w-0 flex-1 items-center gap-2.5 md:hidden">
        <BrandMark name={storeName} logoUrl={logoUrl} className="size-8 rounded-lg text-sm" />
        <span className="truncate text-base font-semibold tracking-[-0.01em] text-ink">{storeName}</span>
      </span>

      {/* Tablet and desktop: where you are */}
      <nav aria-label={t("Admin.Shell.whereYouAre")} className="hidden min-w-0 flex-1 md:block">
        <ol className="flex min-w-0 items-center gap-1.5 text-sm">
          {route && tabKey && (
            <li className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
              {t(route.module.labelKey)}
              <ChevronRight size={14} aria-hidden="true" className="text-subtle" />
            </li>
          )}
          {route && (
            <li className="truncate font-medium text-ink" aria-current="page">{t(tabKey ?? route.module.labelKey)}</li>
          )}
        </ol>
      </nav>

      <button
        type="button"
        onClick={onOpenSearch}
        aria-haspopup="dialog"
        aria-label={t("Admin.Shell.searchAria")}
        className="d-press flex size-11 shrink-0 items-center justify-center gap-2 rounded-[10px] text-muted-foreground outline-none hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring md:h-10 md:w-[min(280px,40vw)] md:justify-start md:bg-muted md:px-3 md:text-sm md:hover:bg-secondary"
      >
        <Search size={18} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
        <span className="hidden flex-1 truncate text-left md:inline">{t("Common.search")}</span>
        <ShortcutHint />
      </button>
      <NotificationBell count={inboxCount} active={location.startsWith("/admin/notifications")} />
    </header>
  );
}
