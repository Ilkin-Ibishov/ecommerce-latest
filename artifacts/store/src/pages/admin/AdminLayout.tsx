import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { ShieldCheck, Menu, Bell } from "lucide-react";
import { I18nProvider, useI18n } from "@/lib/i18n/context";
import { useStoreName } from "@/lib/settings/use-store-name";
import { AdminRoleContext, type AdminUserRole } from "@/lib/hooks/useAdminRole";
import { isStaffAllowedAdminPath } from "./admin-layout/nav";
import { useAdminSession } from "./admin-layout/useAdminSession";
import { AdminSidebar } from "./admin-layout/AdminSidebar";
import { DesignScope } from "@/components/design/DesignScope";
import { PlanBanner } from "@/components/admin/PlanBanner";
import { AdminLoading, AdminErrorScreen, AdminNotStaffScreen, AdminCourierScreen, AdminSignInScreen } from "./admin-layout/AuthScreens";

import { VALID_LOCALES, LOCALE_STORAGE_KEY, DEFAULT_LOCALE, getStoredLocale } from "@/lib/admin-locale";
export { VALID_LOCALES, LOCALE_STORAGE_KEY, DEFAULT_LOCALE, getStoredLocale };
export { isStaffAllowedAdminPath };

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
    <I18nProvider locale={adminLocale}>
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
    authStatus, setAuthStatus, userRole, userId, bootstrapAvailable, inboxCount, authed, verifySession, handleSignOut,
  } = useAdminSession();
  const [loginOpen, setLoginOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false
  );
  const sidebarRef = useRef<HTMLElement>(null);
  const mainContainerRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasSidebarOpenRef = useRef(false);
  const storeName = useStoreName(adminLocale);

  const roleContextValue = useMemo(
    () => ({
      role: (userRole as AdminUserRole) ?? null,
      userId,
      loading: authStatus === "checking",
    }),
    [userRole, userId, authStatus],
  );

  // Close sidebar on route change (mobile navigation)
  useEffect(() => {
    setSidebarOpen(false);
  }, [location]);

  // Track mobile breakpoint so the closed drawer is inert on mobile only
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  // Keep closed mobile drawer out of tab order & AT tree; trap focus inside when open
  useEffect(() => {
    if (sidebarRef.current) {
      sidebarRef.current.inert = isMobile && !sidebarOpen;
    }
    if (mainContainerRef.current) {
      mainContainerRef.current.inert = isMobile && sidebarOpen;
    }
  }, [isMobile, sidebarOpen]);

  // Move focus into the drawer on open and return it to the menu button on close
  useEffect(() => {
    if (sidebarOpen) {
      wasSidebarOpenRef.current = true;
      closeButtonRef.current?.focus();
    } else if (wasSidebarOpenRef.current) {
      wasSidebarOpenRef.current = false;
      menuButtonRef.current?.focus();
    }
  }, [sidebarOpen]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSidebarOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [sidebarOpen]);

  // A staff user opening /admin is sent to /admin/counter
  useEffect(() => {
    if (userRole === "staff" && (location === "/admin" || location === "/admin/")) {
      setLocation("/admin/counter");
    }
  }, [userRole, location, setLocation]);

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
      loginOpen={loginOpen}
      setLoginOpen={setLoginOpen}
      onLoginSuccess={() => {
        setLoginOpen(false);
        setAuthStatus("checking");
        void verifySession();
      }}
    />
  );

  const Sidebar = (
    <AdminSidebar
      sidebarRef={sidebarRef}
      closeButtonRef={closeButtonRef}
      isMobile={isMobile}
      sidebarOpen={sidebarOpen}
      setSidebarOpen={setSidebarOpen}
      storeName={storeName}
      userRole={userRole}
      location={location}
      inboxCount={inboxCount}
      adminLocale={adminLocale}
      setAdminLocale={setAdminLocale}
      onSignOut={() => void handleSignOut()}
    />
  );

  return (
    <div className="admin-theme min-h-screen bg-background text-foreground">
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded-lg focus:bg-primary focus:text-primary-foreground focus:text-sm focus:font-medium"
      >
        {t("Admin.Layout.skipToContent")}
      </a>
      {/* Mobile overlay — darkens content behind open sidebar */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <div className="flex min-h-screen">
        {/* Single sidebar: sticky on desktop, fixed drawer on mobile */}
        {Sidebar}

        {/* Main content */}
        <div ref={mainContainerRef} className="flex-1 flex flex-col min-w-0">
          {/* Mobile top bar */}
          <header className="md:hidden sticky top-0 z-20 flex items-center gap-3 px-4 py-3 bg-card border-b border-border shrink-0">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="p-3 -m-1 rounded-lg hover:bg-muted text-muted-foreground transition"
              aria-label={t("Admin.Layout.openMenu")}
              aria-expanded={sidebarOpen}
              aria-controls="admin-sidebar"
            >
              <Menu size={20} aria-hidden="true" />
            </button>
            <span className="font-bold text-brand">{storeName}</span>
            <span className="text-xs text-muted-foreground">{t("Admin.Layout.mobileAdmin")}</span>
            <Link
              href="/admin/notifications"
              className="relative ml-auto p-3 -m-1 rounded-lg hover:bg-muted text-muted-foreground transition"
              aria-label={t("Admin.Nav.notifications")}
            >
              <Bell size={20} aria-hidden="true" />
              {inboxCount > 0 && (
                <span className="absolute top-1.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                  {inboxCount > 99 ? "99+" : inboxCount}
                </span>
              )}
            </Link>
          </header>

          <main id="admin-main" tabIndex={-1} className="flex-1 p-4 md:p-6 overflow-y-auto focus:outline-none">
            {userRole === "staff" && (location === "/admin" || location === "/admin/") ? null :
             userRole === "staff" && !isStaffAllowedAdminPath(location) ? (
              <div className="flex flex-col items-center justify-center p-12 text-center min-h-[350px]">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-muted mb-4">
                  <ShieldCheck size={24} className="text-muted-foreground" />
                </div>
                <h2 className="text-lg font-semibold mb-2">{t("Admin.Layout.notAvailable")}</h2>
                <p className="text-sm text-muted-foreground max-w-md">
                  {t("Admin.Layout.notAvailableDescription")}
                </p>
              </div>
            ) : (
              <AdminRoleContext.Provider value={roleContextValue}>
                {userRole === "admin" && <PlanBanner />}
                {children}
              </AdminRoleContext.Provider>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
