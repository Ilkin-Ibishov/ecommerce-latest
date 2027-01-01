import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { AdminRoleContext } from "@/lib/hooks/useAdminRole";
import { isOwner, type AdminAccess } from "@/lib/admin-access";
import { canOpen, firstVisibleHref } from "./modules";
import { useMobileDrawer } from "./useMobileDrawer";
import { useAdminMenu } from "./useAdminMenu";
import { AdminMenuContext } from "@/components/admin/admin-menu-context";
import { AdminSidebar } from "./AdminSidebar";
import { AdminTopBar } from "./AdminTopBar";
import { isFormRoute } from "./form-routes";
import { AdminBottomNav } from "./AdminBottomNav";
import { CommandPalette } from "./CommandPalette";
import { PlusSheet } from "./PlusSheet";
import { ModuleHeader } from "./ModuleHeader";
import { headerRoute } from "./module-chrome";
import { ModuleChromeContext } from "@/components/admin/module-chrome-context";
import { PlanBanner } from "@/components/admin/PlanBanner";
import { AdminOwnerOnlyScreen, AdminEmptyRoleScreen } from "./AuthScreens";

export interface AdminAuthedShellProps {
  children: ReactNode;
  adminLocale: string;
  setAdminLocale: (locale: string) => void;
  storeName: string;
  logoUrl: string | null;
  userId: string | null;
  userDisplayName?: string | null;
  access: AdminAccess;
  inboxCount: number;
  onSignOut: () => void;
}

/** Lazy-loaded authenticated admin chrome so unauthenticated `/admin` login skips admin chunks. */
export default function AdminAuthedShell({
  children,
  adminLocale,
  setAdminLocale,
  storeName,
  logoUrl,
  userId,
  userDisplayName,
  access,
  inboxCount,
  onSignOut,
}: AdminAuthedShellProps) {
  const { t } = useI18n();
  const [location, setLocation] = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const [subtitleSlot, setSubtitleSlot] = useState<HTMLElement | null>(null);
  const drawer = useMobileDrawer(location);
  const menu = useAdminMenu(location, drawer.isMobile);
  const menuContextValue = useMemo(() => ({ menuHidden: menu.hidden }), [menu.hidden]);

  const header = headerRoute(location, access);
  const chrome = useMemo(
    () => ({ ownsTitle: header?.own === true, actionsSlot, subtitleSlot }),
    [header?.own, actionsSlot, subtitleSlot],
  );

  const roleContextValue = useMemo(
    () => ({ access, userId, loading: false }),
    [access, userId],
  );

  // #541 (§9.5): the admin opens on the first module the user sees (the owner's Today, a seller's till).
  const home = firstVisibleHref(access);
  const atRoot = location === "/admin" || location === "/admin/";
  const redirectHome = atRoot && !canOpen(access, "/admin") && home !== null && home !== "/admin";
  useEffect(() => {
    if (redirectHome && home) setLocation(home);
  }, [redirectHome, home, setLocation]);

  // Ctrl/⌘K opens the quick jump from anywhere in the admin
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.altKey || e.shiftKey) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const onForm = isFormRoute(location);
  return (
    <AdminRoleContext.Provider value={roleContextValue}>
      <div className={`admin-theme min-h-dvh bg-background text-foreground${onForm ? " admin-no-bottom-nav" : ""}`}>
        <a
          href="#admin-main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded-lg focus:bg-primary focus:text-primary-foreground focus:text-sm focus:font-medium"
        >
          {t("Admin.Layout.skipToContent")}
        </a>
        {/* Phone: dims the page behind the open "More" sheet */}
        {drawer.open && (
          <div
            className="fixed inset-0 z-[35] bg-foreground/45 animate-[d-fade_220ms_var(--d-ease)_both] motion-reduce:animate-none md:hidden"
            onClick={() => drawer.setOpen(false)}
            aria-hidden="true"
          />
        )}

        <div className="flex min-h-dvh">
          {/* Single menu: sticky sidebar on tablet/desktop, "More" sheet on phones */}
          <AdminSidebar
            sidebarRef={drawer.sidebarRef}
            closeButtonRef={drawer.closeButtonRef}
            isMobile={drawer.isMobile}
            sidebarOpen={drawer.open}
            setSidebarOpen={drawer.setOpen}
            desktopHidden={menu.hidden}
            storeName={storeName}
            logoUrl={logoUrl}
            access={access}
            userDisplayName={userDisplayName}
            location={location}
            adminLocale={adminLocale}
            setAdminLocale={setAdminLocale}
            onSignOut={onSignOut}
          />

          <div ref={drawer.mainContainerRef} className="flex min-w-0 flex-1 flex-col">
            <AdminTopBar
              storeName={storeName}
              logoUrl={logoUrl}
              location={location}
              inboxCount={inboxCount}
              menuHidden={menu.hidden}
              onToggleMenu={menu.toggle}
              onOpenSearch={() => setPaletteOpen(true)}
            />

            <main
              id="admin-main"
              tabIndex={-1}
              className={`mx-auto w-full min-w-0 flex-1 px-4 ${onForm ? "pb-6" : "pb-28"} pt-4 focus:outline-none md:px-6 md:pb-10 md:pt-4 lg:px-8 ${menu.hidden && menu.isTill ? "max-w-none" : "max-w-[1296px]"}`}
            >
              {redirectHome ? null : home === null && !isOwner(access) ? (
                <AdminEmptyRoleScreen />
              ) : !canOpen(access, location) ? (
                <AdminOwnerOnlyScreen homeHref={home} />
              ) : (
                <AdminMenuContext.Provider value={menuContextValue}>
                  <ModuleChromeContext.Provider value={chrome}>
                    {header && <ModuleHeader route={header} setActionsSlot={setActionsSlot} setSubtitleSlot={setSubtitleSlot} />}
                    {isOwner(access) && <PlanBanner />}
                    {children}
                  </ModuleChromeContext.Provider>
                </AdminMenuContext.Provider>
              )}
            </main>

            {!onForm && <AdminBottomNav
              access={access}
              location={location}
              menuButtonRef={drawer.menuButtonRef}
              menuOpen={drawer.open}
              onOpenMenu={() => drawer.setOpen(true)}
              onOpenPlus={() => setPlusOpen(true)}
            />}
          </div>
        </div>

        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} access={access} />
        <PlusSheet open={plusOpen} onOpenChange={setPlusOpen} access={access} />
      </div>
    </AdminRoleContext.Provider>
  );
}
