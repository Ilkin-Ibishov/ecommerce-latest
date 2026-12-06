import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  LayoutDashboard, Package, Boxes, BookmarkCheck, ClipboardCheck, ShoppingCart, Users, Tag, FolderOpen,
  MessageSquare, FileText, LogOut, ShieldCheck, Image, Menu, X, Settings2,
  BookOpen, Award, ScanLine, PackagePlus, Bell,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { apiUrl } from "@/lib/api";
import { adminFetch, ADMIN_UNAUTHORIZED_EVENT } from "@/lib/admin-fetch";
import { toast } from "@/hooks/use-toast";
import { LoginModal } from "@/components/auth/LoginModal";
import { I18nProvider, useI18n } from "@/lib/i18n/context";
import { LocaleSwitcher } from "@/components/admin/LocaleSwitcher";
import { useStoreName } from "@/lib/settings/use-store-name";
import { AdminRoleContext, type AdminUserRole } from "@/lib/hooks/useAdminRole";

export const VALID_LOCALES = ["az", "ru", "en"] as const;
export const LOCALE_STORAGE_KEY = "admin-locale";
export const DEFAULT_LOCALE = "en";

export function getStoredLocale(): string {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored && (VALID_LOCALES as readonly string[]).includes(stored)) return stored;
  } catch { /* localStorage unavailable (private browsing) */ }
  return DEFAULT_LOCALE;
}

export function isStaffAllowedAdminPath(path: string): boolean {
  if (path === "/admin/inventory/reorder" || path.startsWith("/admin/inventory/reorder/")) {
    return false;
  }
  return (
    path === "/admin/inventory" ||
    path.startsWith("/admin/counter") ||
    path.startsWith("/admin/reservations") ||
    path.startsWith("/admin/stocktakes") ||
    path.startsWith("/admin/notifications")
  );
}

const navItems = [
  { href: "/admin", labelKey: "Admin.Nav.dashboard", icon: LayoutDashboard, adminOnly: true },
  { href: "/admin/notifications", labelKey: "Admin.Nav.notifications", icon: Bell },
  { href: "/admin/products", labelKey: "Admin.Nav.products", icon: Package, adminOnly: true },
  { href: "/admin/inventory", labelKey: "Admin.Nav.inventory", icon: Boxes },
  { href: "/admin/counter", labelKey: "Admin.Nav.counter", icon: ScanLine },
  { href: "/admin/reservations", labelKey: "Admin.Nav.reservations", icon: BookmarkCheck },
  { href: "/admin/bundles", labelKey: "Admin.Nav.bundles", icon: PackagePlus, adminOnly: true },
  { href: "/admin/stocktakes", labelKey: "Admin.Nav.stocktakes", icon: ClipboardCheck },
  { href: "/admin/orders", labelKey: "Admin.Nav.orders", icon: ShoppingCart, adminOnly: true },
  { href: "/admin/users", labelKey: "Admin.Nav.customers", icon: Users, adminOnly: true },
  { href: "/admin/coupons", labelKey: "Admin.Nav.coupons", icon: Tag, adminOnly: true },
  { href: "/admin/banners", labelKey: "Admin.Nav.banners", icon: Image, adminOnly: true },
  { href: "/admin/brands", labelKey: "Admin.Nav.brands", icon: Award, adminOnly: true },
  { href: "/admin/categories", labelKey: "Admin.Nav.categories", icon: FolderOpen, adminOnly: true },
  { href: "/admin/comments", labelKey: "Admin.Nav.comments", icon: MessageSquare, adminOnly: true },
  { href: "/admin/audit", labelKey: "Admin.Nav.audit", icon: FileText, adminOnly: true },
  { href: "/admin/pages", labelKey: "Admin.Nav.pages", icon: BookOpen, adminOnly: true },
  { href: "/admin/settings", labelKey: "Admin.Nav.settings", icon: Settings2, adminOnly: true },
];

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
      <AdminLayoutInner adminLocale={adminLocale} setAdminLocale={setAdminLocale}>
        {children}
      </AdminLayoutInner>
    </I18nProvider>
  );
}

type AuthStatus = "checking" | "authed" | "unauthenticated" | "not_staff" | "error";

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
  const tRef = useRef(t);
  tRef.current = t;
  const [location, setLocation] = useLocation();
  const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
  const [userRole, setUserRole] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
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
  const [inboxCount, setInboxCount] = useState<number>(0);
  const storeName = useStoreName(adminLocale);
  const authed = authStatus === "authed";
  const checkSeqRef = useRef(0);

  const fetchBootstrapStatus = useCallback(async () => {
    try {
      const res = await fetch(apiUrl("/bootstrap/status"));
      if (res.ok) {
        const json = await res.json();
        setBootstrapAvailable(json?.available === true);
      }
    } catch {
      // ignore
    }
  }, []);

  const verifySession = useCallback(async () => {
    const seq = ++checkSeqRef.current;
    const supabase = createClient();
    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (seq !== checkSeqRef.current) return;

      if (userError) {
        // Distinguish missing/expired session from transient network/auth failures.
        const msg = userError.message?.toLowerCase() ?? "";
        const isSessionMissing =
          userError.status === 401 ||
          userError.status === 403 ||
          msg.includes("session") ||
          msg.includes("jwt") ||
          msg.includes("token");
        if (isSessionMissing) {
          setUserRole(null);
          setUserId(null);
          setAuthStatus("unauthenticated");
          await fetchBootstrapStatus();
          return;
        }
        setUserRole(null);
        setUserId(null);
        setAuthStatus("error");
        return;
      }

      if (!user) {
        setUserRole(null);
        setUserId(null);
        setAuthStatus("unauthenticated");
        await fetchBootstrapStatus();
        return;
      }

      const { data, error: roleError } = await supabase
        .from("users")
        .select("role")
        .eq("id", user.id)
        .single();
      if (seq !== checkSeqRef.current) return;

      if (roleError && roleError.code !== "PGRST116") {
        setUserRole(null);
        setUserId(null);
        setAuthStatus("error");
        return;
      }

      if (data?.role === "admin" || data?.role === "staff") {
        setUserRole(data.role);
        setUserId(user.id ?? null);
        setAuthStatus("authed");
      } else {
        setUserRole(data?.role ?? null);
        setUserId(user.id ?? null);
        setAuthStatus("not_staff");
        await fetchBootstrapStatus();
      }
    } catch {
      if (seq !== checkSeqRef.current) return;
      setUserRole(null);
      setUserId(null);
      setAuthStatus("error");
    }
  }, [fetchBootstrapStatus]);

  const refreshInboxCount = useCallback(async () => {
    if (!authed) return;
    try {
      const res = await adminFetch(apiUrl("/admin/inbox/count"));
      if (res.ok) {
        const json = await res.json();
        if (typeof json?.count === "number") {
          setInboxCount(json.count);
        }
      }
    } catch {
      // ignore
    }
  }, [authed]);

  useEffect(() => {
    if (authed) {
      refreshInboxCount();
    }
  }, [authed, refreshInboxCount]);

  useEffect(() => {
    if (!authed) return;
    const handleInboxChanged = () => {
      refreshInboxCount();
    };
    window.addEventListener("admin-inbox-changed", handleInboxChanged);
    return () => {
      window.removeEventListener("admin-inbox-changed", handleInboxChanged);
    };
  }, [authed, refreshInboxCount]);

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

  // Initial auth check + cross-tab / token-expiry subscription (SHL-007)
  useEffect(() => {
    verifySession();

    const supabase = createClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        checkSeqRef.current += 1;
        setUserRole(null);
        setAuthStatus("unauthenticated");
        setInboxCount(0);
        void fetchBootstrapStatus();
      } else if (
        event === "SIGNED_IN" ||
        event === "TOKEN_REFRESHED" ||
        event === "USER_UPDATED"
      ) {
        void verifySession();
      }
    });

    const handleUnauthorized = () => {
      checkSeqRef.current += 1;
      setUserRole(null);
      setAuthStatus("unauthenticated");
      setInboxCount(0);
      toast({
        title: tRef.current("Admin.Common.error"),
        description: tRef.current("Admin.Counter.sessionExpired"),
        variant: "destructive",
      });
    };
    window.addEventListener(ADMIN_UNAUTHORIZED_EVENT, handleUnauthorized);

    return () => {
      subscription.unsubscribe();
      window.removeEventListener(ADMIN_UNAUTHORIZED_EVENT, handleUnauthorized);
    };
  }, [verifySession, fetchBootstrapStatus]);

  const handleSignOut = async (redirectTo: string | null = "/az") => {
    const supabase = createClient();
    try {
      await supabase.auth.signOut();
    } catch {
      // Even if signOut fails (e.g. network error), reset local UI state and leave admin.
    } finally {
      checkSeqRef.current += 1;
      setUserRole(null);
      setAuthStatus("unauthenticated");
      setInboxCount(0);
      if (redirectTo) {
        window.location.href = redirectTo;
      }
    }
  };

  if (authStatus === "checking") return (
    <div className="admin-theme min-h-screen flex items-center justify-center bg-background text-foreground">
      <p className="text-muted-foreground">{t("Admin.Layout.loading")}</p>
    </div>
  );

  if (authStatus === "error") return (
    <div className="admin-theme min-h-screen flex items-center justify-center bg-background text-foreground">
      <div className="text-center max-w-sm mx-auto px-4" role="alert">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-destructive/10 mb-4">
          <ShieldCheck size={28} className="text-destructive" />
        </div>
        <h1 className="text-2xl font-bold mb-2">{t("Admin.Common.error")}</h1>
        <p className="text-muted-foreground mb-6">{t("Admin.Common.networkError")}</p>
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => {
              setAuthStatus("checking");
              void verifySession();
            }}
            className="px-5 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:bg-primary/90 transition"
          >
            {t("Admin.Common.retry")}
          </button>
          <Link href="/az" className="text-sm text-muted-foreground hover:text-foreground transition">
            {t("Admin.Layout.returnToStore")}
          </Link>
        </div>
      </div>
    </div>
  );

  if (authStatus === "not_staff") return (
    <div className="admin-theme min-h-screen flex items-center justify-center bg-background text-foreground">
      <div className="text-center max-w-sm mx-auto px-4">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-muted mb-4">
          <ShieldCheck size={28} className="text-muted-foreground" />
        </div>
        <h1 className="text-2xl font-bold mb-2">{t("Admin.Layout.notAvailable")}</h1>
        <p className="text-muted-foreground mb-6">{t("Admin.Layout.notAvailableDescription")}</p>
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => void handleSignOut(null)}
            className="px-5 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:bg-primary/90 transition"
          >
            {t("Admin.Layout.signOut")}
          </button>
          {bootstrapAvailable && (
            <Link href="/admin/setup"
              className="px-5 py-2.5 border border-border rounded-xl text-sm font-medium hover:bg-muted/50 transition block">
              {t("Admin.Layout.firstTimeSetup")}
            </Link>
          )}
          <Link href="/az" className="text-sm text-muted-foreground hover:text-foreground transition">
            {t("Admin.Layout.returnToStore")}
          </Link>
        </div>
      </div>
    </div>
  );

  if (!authed) return (
    <div className="admin-theme min-h-screen flex items-center justify-center bg-background text-foreground">
      <div className="text-center max-w-sm mx-auto px-4">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-primary/10 mb-4">
          <ShieldCheck size={28} className="text-primary" />
        </div>
        <h1 className="text-2xl font-bold mb-2">{t("Admin.Layout.adminAccessRequired")}</h1>
        <p className="text-muted-foreground mb-6">{t("Admin.Layout.signInDescription")}</p>
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => setLoginOpen(true)}
            className="px-5 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:bg-primary/90 transition">
            {t("Admin.Layout.signInWithPhone")}
          </button>
          {bootstrapAvailable && (
            <Link href="/admin/setup"
              className="px-5 py-2.5 border border-border rounded-xl text-sm font-medium hover:bg-muted/50 transition block">
              {t("Admin.Layout.firstTimeSetup")}
            </Link>
          )}
          <Link href="/az" className="text-sm text-muted-foreground hover:text-foreground transition">
            {t("Admin.Layout.returnToStore")}
          </Link>
        </div>
      </div>
      <LoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSuccess={() => {
          setLoginOpen(false);
          setAuthStatus("checking");
          void verifySession();
        }}
      />
    </div>
  );

  const Sidebar = (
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
                  {inboxCount}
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
          onClick={() => void handleSignOut()}
          className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-muted-foreground hover:bg-muted/50 hover:text-foreground transition w-full"
        >
          <LogOut size={16} aria-hidden="true" />
          {t("Admin.Layout.signOut")}
        </button>
      </div>
    </aside>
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
            <span className="font-bold text-primary">{storeName}</span>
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
                {children}
              </AdminRoleContext.Provider>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
