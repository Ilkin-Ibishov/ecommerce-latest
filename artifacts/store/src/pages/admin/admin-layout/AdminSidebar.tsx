import { Link } from "wouter";
import { LogOut, X } from "lucide-react";
import { LocaleSwitcher } from "@/components/admin/LocaleSwitcher";
import { LOCALE_STORAGE_KEY } from "@/lib/admin-locale";
import { useI18n } from "@/lib/i18n/context";
import { navItems } from "./nav";

export function AdminSidebar({
  sidebarRef,
  closeButtonRef,
  isMobile,
  sidebarOpen,
  setSidebarOpen,
  storeName,
  userRole,
  location,
  inboxCount,
  adminLocale,
  setAdminLocale,
  onSignOut,
}: {
  sidebarRef: React.RefObject<HTMLElement | null>;
  closeButtonRef: React.RefObject<HTMLButtonElement | null>;
  isMobile: boolean;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  storeName: string;
  userRole: string | null;
  location: string;
  inboxCount: number;
  adminLocale: string;
  setAdminLocale: (locale: string) => void;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  return (
    <aside
      ref={sidebarRef}
      id="admin-sidebar"
      role={isMobile && sidebarOpen ? "dialog" : undefined}
      aria-modal={isMobile && sidebarOpen ? true : undefined}
      aria-label={isMobile && sidebarOpen ? t("Admin.Layout.adminPanel") : undefined}
      className={`
      fixed top-0 left-0 h-full z-40 w-56 bg-card border-r border-border shrink-0
      flex flex-col transition-transform duration-200 ease-in-out
      md:translate-x-0 md:sticky md:top-0 md:h-screen
      ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}
    `}>
      <div className="px-5 py-5 border-b border-border flex items-center justify-between shrink-0">
        <div>
          <span className="font-bold text-lg text-primary">{storeName}</span>
          <p className="text-xs text-muted-foreground mt-0.5">{t("Admin.Layout.adminPanel")}</p>
        </div>
        {/* Close button — mobile only */}
        <button
          ref={closeButtonRef}
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="md:hidden p-1.5 rounded-lg hover:bg-muted text-muted-foreground transition"
          aria-label={t("Admin.Layout.closeMenu")}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <nav aria-label={t("Admin.Layout.adminPanel")} className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.filter((item) => !item.adminOnly || userRole === "admin").map(({ href, labelKey, icon: Icon }) => {
          const active = href === "/admin" ? location === "/admin" : location.startsWith(href);
          const isNotifications = href === "/admin/notifications";
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center justify-between px-3 py-2 rounded-lg text-sm transition ${
                active ? "bg-primary/20 text-primary font-medium" : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon size={16} aria-hidden="true" />
                {t(labelKey)}
              </span>
              {isNotifications && inboxCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-destructive-foreground">
                  {inboxCount > 99 ? "99+" : inboxCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="px-3 py-2 border-t border-border shrink-0">
        <LocaleSwitcher
          current={adminLocale}
          onChange={(locale) => {
            localStorage.setItem(LOCALE_STORAGE_KEY, locale);
            setAdminLocale(locale);
          }}
        />
      </div>
      <div className="p-3 border-t border-border shrink-0">
        <button
          type="button"
          onClick={onSignOut}
          className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-muted-foreground hover:bg-muted/50 hover:text-foreground transition w-full"
        >
          <LogOut size={16} aria-hidden="true" />
          {t("Admin.Layout.signOut")}
        </button>
      </div>
    </aside>
  );
}
