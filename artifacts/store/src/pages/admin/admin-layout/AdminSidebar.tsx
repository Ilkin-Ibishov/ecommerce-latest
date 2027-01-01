import { isOwner, type AdminAccess } from "@/lib/admin-access";
import { ArrowUpRight, Globe, X } from "lucide-react";
import { MotionConfig } from "framer-motion";
import { LOCALE_STORAGE_KEY } from "@/lib/admin-locale";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { BrandMark } from "./BrandMark";
import { SidebarNav } from "./SidebarNav";
import { AdminAccountMenu } from "./AdminAccountMenu";

/**
 * One element, two looks. Tablet and desktop: the sticky 248 px sidebar (shop, module
 * menu, Settings, shop link, panel language, account menu; search and sidebar toggle sit in the top bar).
 * Phone: the "More" sheet that slides up from the bottom bar, with the same menu as white cards on a grey page.
 */
export function AdminSidebar({
  sidebarRef,
  closeButtonRef,
  isMobile,
  sidebarOpen,
  setSidebarOpen,
  desktopHidden,
  storeName,
  logoUrl,
  access,
  userDisplayName,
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
  storeName: string;
  logoUrl?: string | null;
  access: AdminAccess;
  userDisplayName?: string | null;
  location: string;
  adminLocale: string;
  setAdminLocale: (locale: string) => void;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  // #541: an employee sees their store role's name (Satıcı, Kassir, …).
  const roleLabel = isOwner(access) ? t("Admin.Shell.roleOwner") : access.storeRole?.name?.trim() || t("Admin.Shell.roleStaff");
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

        {/* Footer: shop link, account menu (with panel language and sign out) */}
        <div className="shrink-0 space-y-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 md:px-3 md:pb-3">
          <a
            href={storeHref}
            target="_blank"
            rel="noreferrer"
            className="hidden min-h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-sm text-text-2 transition-colors hover:bg-muted hover:text-ink md:flex"
          >
            <Globe size={18} strokeWidth={1.8} aria-hidden="true" className="shrink-0 text-muted-foreground" />
            <span className="flex-1 truncate">{t("Admin.Shell.viewStore")}</span>
            <ArrowUpRight size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
          </a>
          <AdminAccountMenu
            displayName={userDisplayName}
            roleLabel={roleLabel}
            adminLocale={adminLocale}
            onChangeLocale={(locale) => {
              localStorage.setItem(LOCALE_STORAGE_KEY, locale);
              setAdminLocale(locale);
            }}
            onSignOut={onSignOut}
          />
        </div>
      </MotionConfig>
    </aside>
  );
}
