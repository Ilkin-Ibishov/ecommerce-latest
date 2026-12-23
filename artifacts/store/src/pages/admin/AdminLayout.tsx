import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { I18nProvider, useI18n } from "@/lib/i18n/context";
import { AdminRoleContext } from "@/lib/hooks/useAdminRole";
import { isOwner } from "@/lib/admin-access";
import { canOpen, firstVisibleHref } from "./admin-layout/modules";
import { useAdminSession } from "./admin-layout/useAdminSession";
import { useMobileDrawer } from "./admin-layout/useMobileDrawer";
import { useAdminMenu } from "./admin-layout/useAdminMenu";
import { AdminMenuContext } from "@/components/admin/admin-menu-context";
import { useStoreBrand } from "./admin-layout/useStoreBrand";
import { AdminSidebar } from "./admin-layout/AdminSidebar";
import { AdminTopBar } from "./admin-layout/AdminTopBar";
import { AdminBottomNav } from "./admin-layout/AdminBottomNav";
import { CommandPalette } from "./admin-layout/CommandPalette";
import { PlusSheet } from "./admin-layout/PlusSheet";
import { DesignScope } from "@/components/design/DesignScope";
import { ModuleHeader } from "./admin-layout/ModuleHeader";
import { headerRoute } from "./admin-layout/module-chrome";
import { ModuleChromeContext } from "@/components/admin/module-chrome-context";
import { PlanBanner } from "@/components/admin/PlanBanner";
import {
  AdminLoading, AdminErrorScreen, AdminNotStaffScreen, AdminCourierScreen, AdminSignInScreen, AdminOwnerOnlyScreen,
  AdminEmptyRoleScreen,
} from "./admin-layout/AuthScreens";

import { VALID_LOCALES, LOCALE_STORAGE_KEY, DEFAULT_LOCALE, getStoredLocale } from "@/lib/admin-locale";
export { VALID_LOCALES, LOCALE_STORAGE_KEY, DEFAULT_LOCALE, getStoredLocale };

export default function AdminLayout({ children }: { children: ReactNode }) {
  const [adminLocale, setAdminLocale] = useState<string>(getStoredLocale);

  // Persist fallback locale when stored value is invalid or missing
  useEffect(() => {
    try {
      const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
      if (!stored || !(VALID_LOCALES as readonly string[]).includes(stored)) {
        localStorage.setItem(LOCALE_STORAGE_KEY, DEFAULT_LOCALE);
      }
    } catch { /* localStorage unavailable */ }
  }, []);

  return (
    <I18nProvider locale={adminLocale} includeAdmin>
      <DesignScope />
      <AdminLayoutInner adminLocale={adminLocale} setAdminLocale={setAdminLocale}>
        {children}
      </AdminLayoutInner>
    </I18nProvider>
  );
}

function AdminLayoutInner({
  children,
  adminLocale,
  setAdminLocale,
}: {
  children: ReactNode;
  adminLocale: string;
  setAdminLocale: (locale: string) => void;
}) {
  const { t } = useI18n();
  const [location, setLocation] = useLocation();
  const {
    authStatus, setAuthStatus, userId, access, bootstrapAvailable, inboxCount, authed, verifySession, refreshAccess,
    handleSignOut, sessionExpired,
  } = useAdminSession();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const [subtitleSlot, setSubtitleSlot] = useState<HTMLElement | null>(null);
  const drawer = useMobileDrawer(location);
  const menu = useAdminMenu(location, drawer.isMobile);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const menuContextValue = useMemo(() => ({ menuHidden: menu.hidden }), [menu.hidden]);
  // The shop's own name, logo and accent (see useStoreBrand).
  const { storeName, logoUrl } = useStoreBrand(adminLocale);

  const header = headerRoute(location, access);
  const chrome = useMemo(
    () => ({ ownsTitle: header?.own === true, actionsSlot, subtitleSlot }),
    [header?.own, actionsSlot, subtitleSlot],
  );

  const roleContextValue = useMemo(
    () => ({ access, userId, loading: authStatus === "checking" }),
    [access, userId, authStatus],
  );

  // #541 (§9.5): the admin opens on the first module the user sees (the owner's Today, a seller's till).
  const home = firstVisibleHref(access);
  const atRoot = location === "/admin" || location === "/admin/";
  const redirectHome = authed && atRoot && !canOpen(access, "/admin") && home !== null && home !== "/admin";
  useEffect(() => {
    if (redirectHome && home) setLocation(home);
  }, [redirectHome, home, setLocation]);

  // §9.5: a changed role shows on the next navigation (and window focus, in useAdminSession) without a new sign-in.
  const lastLocation = useRef(location);
  useEffect(() => {
    if (lastLocation.current === location) return;
    lastLocation.current = location;
    void refreshAccess();
  }, [location, refreshAccess]);

  // Ctrl/⌘K opens the quick jump from anywhere in the admin
  useEffect(() => {
    if (!authed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.altKey || e.shiftKey) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [authed]);

  if (authStatus === "checking") return <AdminLoading />;

  if (authStatus === "error") return (
    <AdminErrorScreen
      onRetry={() => {
        setAuthStatus("checking");
        void verifySession();
      }}
    />
  );

  if (authStatus === "not_staff") return (
    <AdminNotStaffScreen bootstrapAvailable={bootstrapAvailable} onSignOut={() => void handleSignOut(null)} />
  );

  if (authStatus === "courier") return <AdminCourierScreen onSignOut={() => void handleSignOut(null)} />;

  if (!authed) return (
    <AdminSignInScreen
      bootstrapAvailable={bootstrapAvailable}
      storeName={storeName}
      logoUrl={logoUrl}
      expired={sessionExpired}
      onLoginSuccess={() => {
        setAuthStatus("checking");
        void verifySession();
      }}
    />
  );

  return (
    <AdminRoleContext.Provider value={roleContextValue}>
    <div className="admin-theme min-h-dvh bg-background text-foreground">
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
          onHide={() => {
            menu.toggle();
            menuToggleRef.current?.focus();
          }}
          storeName={storeName}
          logoUrl={logoUrl}
          access={access}
          location={location}
          adminLocale={adminLocale}
          setAdminLocale={setAdminLocale}
          onSignOut={() => void handleSignOut()}
        />

        <div ref={drawer.mainContainerRef} className="flex min-w-0 flex-1 flex-col">
          <AdminTopBar
            storeName={storeName}
            logoUrl={logoUrl}
            location={location}
            inboxCount={inboxCount}
            menuHidden={menu.hidden}
            onToggleMenu={menu.toggle}
            menuToggleRef={menuToggleRef}
            onOpenSearch={() => setPaletteOpen(true)}
          />

          <main
            id="admin-main"
            tabIndex={-1}
            className={`mx-auto w-full min-w-0 flex-1 px-4 pb-28 pt-5 focus:outline-none md:px-6 md:pb-10 md:pt-6 lg:px-8 lg:pt-7 ${menu.hidden && menu.isTill ? "max-w-none" : "max-w-[1296px]"}`}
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

          <AdminBottomNav
            access={access}
            location={location}
            menuButtonRef={drawer.menuButtonRef}
            menuOpen={drawer.open}
            onOpenMenu={() => drawer.setOpen(true)}
            onOpenPlus={() => setPlusOpen(true)}
          />
        </div>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} access={access} />
      <PlusSheet open={plusOpen} onOpenChange={setPlusOpen} access={access} />
    </div>
    </AdminRoleContext.Provider>
  );
}
