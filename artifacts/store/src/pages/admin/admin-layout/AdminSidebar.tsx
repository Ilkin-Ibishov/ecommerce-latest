import { isOwner, type AdminAccess } from "@/lib/admin-access";
import { ArrowUpRight, LogOut, PanelLeftClose, X } from "lucide-react";
import { MotionConfig } from "framer-motion";
import { LocaleSwitcher } from "@/components/admin/LocaleSwitcher";
import { LOCALE_STORAGE_KEY } from "@/lib/admin-locale";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { BrandMark } from "./BrandMark";
import { SidebarNav } from "./SidebarNav";

/**
 * One element, two looks. Tablet and desktop: the sticky 248 px sidebar (shop, module
 * menu, Settings, shop link, language, sign out; search sits in the top bar). Phone: the "More" sheet that slides up from the
 * bottom bar, with the same menu as white cards on a grey page.
 */
export function AdminSidebar({
  sidebarRef,
  closeButtonRef,
  isMobile,
  sidebarOpen,
  setSidebarOpen,
  desktopHidden,
  onHide,
  storeName,
  logoUrl,
  access,
  location,
  adminLocale,
  setAdminLocale,
  onSignOut,
}: {
  sidebarRef: React.RefObject<HTMLElement | null>;
  closeButtonRef: React.RefObject<HTMLButtonElement | null>;
  isMobile: boolean;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  desktopHidden?: boolean;
  onHide?: () => void;
  storeName: string;
  logoUrl?: string | null;
  access: AdminAccess;
  location: string;
  adminLocale: string;
  setAdminLocale: (locale: string) => void;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  // #541: an employee sees their store role's name (Satıcı, Kassir, …).
  const roleLabel = isOwner(access) ? t("Admin.Shell.roleOwner") : access.storeRole?.name || t("Admin.Shell.roleStaff");
  const storeHref = `/${adminLocale}`;
  return (
    <aside
      ref={sidebarRef}
      id="admin-sidebar"
      role={isMobile && sidebarOpen ? "dialog" : undefined}
      aria-modal={isMobile && sidebarOpen ? true : undefined}
      aria-label={isMobile && sidebarOpen ? t("Admin.Layout.adminPanel") : undefined}
      className={cn(
        "flex flex-col",
        "max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-40 max-md:max-h-[92dvh] max-md:rounded-t-2xl max-md:bg-muted",
        "max-md:transition-transform max-md:duration-(--d-change) max-md:ease-d max-md:motion-reduce:transition-none",
        sidebarOpen ? "max-md:translate-y-0 max-md:shadow-xl" : "max-md:translate-y-full",
        "md:sticky md:top-0 md:h-dvh md:w-56 md:shrink-0 md:border-r md:border-border md:bg-card lg:w-[248px]",
        desktopHidden && "md:hidden",
      )}
    >
      <MotionConfig reducedMotion="user">
        {/* Phone sheet handle and header */}
        <div className="shrink-0 md:hidden">
          <span aria-hidden="true" className="mx-auto mt-2.5 block h-1 w-10 rounded-full bg-input" />
        </div>

        {/* Shop row */}
        <div className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-3 max-md:border-b max-md:border-border max-md:bg-card md:px-3 md:pb-2 md:pt-[18px]">
          <BrandMark name={storeName} logoUrl={logoUrl} className="max-md:size-11 max-md:rounded-xl" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[17px] font-semibold tracking-[-0.02em] text-ink md:text-base">{storeName}</span>
            <span className="truncate text-xs text-muted-foreground max-md:text-[13px]">{roleLabel}</span>
          </span>
          {onHide && (
            <button
              type="button"
              onClick={onHide}
              aria-label={t("Admin.Layout.hideMenu")}
              aria-controls="admin-sidebar"
              aria-expanded={!desktopHidden}
              title={t("Admin.Layout.hideMenu")}
              className="d-press hidden size-11 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground outline-none hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring md:flex lg:size-9"
            >
              <PanelLeftClose size={18} strokeWidth={1.8} aria-hidden="true" />
            </button>
          )}
          <a
            href={storeHref}
            target="_blank"
            rel="noreferrer"
            className="d-link text-sm font-semibold text-ink md:hidden"
          >
            {t("Admin.Shell.viewStoreShort")}
            <ArrowUpRight size={14} aria-hidden="true" className="ml-0.5 inline" />
          </a>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="d-press flex size-11 items-center justify-center rounded-[10px] text-ink hover:bg-muted md:hidden"
            aria-label={t("Admin.Layout.closeMenu")}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 md:px-3 md:py-1 md:[scrollbar-width:none] md:[&::-webkit-scrollbar]:hidden">
          <SidebarNav access={access} location={location} onNavigate={() => setSidebarOpen(false)} />
        </div>

        {/* Footer: shop link, language, who is signed in */}
        <div className="shrink-0 space-y-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 md:px-3 md:pb-3">
          <a
            href={storeHref}
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1 px-2.5 text-sm text-muted-foreground transition-colors hover:text-ink md:inline-flex"
          >
            {t("Admin.Shell.viewStore")}
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <div className="px-1 md:px-1.5">
            <LocaleSwitcher
              current={adminLocale}
              onChange={(locale) => {
                localStorage.setItem(LOCALE_STORAGE_KEY, locale);
                setAdminLocale(locale);
              }}
            />
          </div>
          <div className="flex items-center gap-2.5 rounded-2xl bg-card p-2 md:rounded-none md:border-t md:border-border md:bg-transparent md:px-1.5 md:pb-0 md:pt-3">
            <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-[13px] font-semibold text-ink">
              {Array.from(roleLabel)[0]}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm text-ink">{roleLabel}</span>
            <button
              type="button"
              onClick={onSignOut}
              className="d-press inline-flex min-h-11 items-center gap-2 rounded-[10px] px-2.5 text-sm text-muted-foreground outline-none hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring md:min-h-9"
            >
              <LogOut size={16} aria-hidden="true" />
              {t("Admin.Layout.signOut")}
            </button>
          </div>
        </div>
      </MotionConfig>
    </aside>
  );
}
