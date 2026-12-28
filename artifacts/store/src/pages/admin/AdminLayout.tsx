import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { I18nProvider, useI18n } from "@/lib/i18n/context";
import { lazyPage as lazy } from "@/lib/lazy-page";
import { useAdminSession } from "./admin-layout/useAdminSession";
import { useStoreBrand } from "./admin-layout/useStoreBrand";
import { DesignScope } from "@/components/design/DesignScope";
import {
  AdminLoading,
  AdminErrorScreen,
  AdminNotStaffScreen,
  AdminCourierScreen,
  AdminSignInScreen,
} from "./admin-layout/AuthScreens";

import { VALID_LOCALES, LOCALE_STORAGE_KEY, DEFAULT_LOCALE, getStoredLocale } from "@/lib/admin-locale";
export { VALID_LOCALES, LOCALE_STORAGE_KEY, DEFAULT_LOCALE, getStoredLocale };

const AdminAuthedShell = lazy(() => import("./admin-layout/AdminAuthedShell"));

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

  const handleChangeLocale = (locale: string) => {
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch { /* localStorage unavailable */ }
    setAdminLocale(locale);
  };

  return (
    <I18nProvider locale={adminLocale} includeAdmin>
      <DesignScope />
      <AdminLayoutInner adminLocale={adminLocale} setAdminLocale={handleChangeLocale}>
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
  const { ready } = useI18n();
  const hasLoadedI18nRef = useRef(false);
  if (ready !== false) {
    hasLoadedI18nRef.current = true;
  }
  const [location] = useLocation();
  const {
    authStatus,
    setAuthStatus,
    userId,
    userDisplayName,
    access,
    bootstrapAvailable,
    inboxCount,
    authed,
    verifySession,
    refreshAccess,
    handleSignOut,
    sessionExpired,
  } = useAdminSession();
  // The shop's own name, logo and accent (see useStoreBrand).
  const { storeName, logoUrl } = useStoreBrand(adminLocale);

  // §9.5: a changed role shows on the next navigation (and window focus, in useAdminSession) without a new sign-in.
  const lastLocation = useRef(location);
  useEffect(() => {
    if (lastLocation.current === location) return;
    lastLocation.current = location;
    void refreshAccess();
  }, [location, refreshAccess]);

  // Wait for the initial admin dictionary before showing auth screens or the shell so keys never flash or shift layout.
  // Once loaded, switching adminLocale keeps the authenticated shell mounted to preserve unsaved form state.
  if ((!hasLoadedI18nRef.current && ready === false) || authStatus === "checking") return <AdminLoading />;

  if (authStatus === "error") {
    return (
      <AdminErrorScreen
        onRetry={() => {
          setAuthStatus("checking");
          void verifySession();
        }}
      />
    );
  }

  if (authStatus === "not_staff") {
    return <AdminNotStaffScreen bootstrapAvailable={bootstrapAvailable} onSignOut={() => void handleSignOut(null)} />;
  }

  if (authStatus === "courier") {
    return <AdminCourierScreen onSignOut={() => void handleSignOut(null)} />;
  }

  if (!authed) {
    return (
      <AdminSignInScreen
        bootstrapAvailable={bootstrapAvailable}
        storeName={storeName}
        logoUrl={logoUrl}
        expired={sessionExpired}
        adminLocale={adminLocale}
        onChangeLocale={setAdminLocale}
        onLoginSuccess={() => {
          setAuthStatus("checking");
          void verifySession();
        }}
      />
    );
  }

  return (
    <Suspense fallback={<AdminLoading />}>
      <AdminAuthedShell
        adminLocale={adminLocale}
        setAdminLocale={setAdminLocale}
        storeName={storeName}
        logoUrl={logoUrl}
        userId={userId}
        userDisplayName={userDisplayName}
        access={access}
        inboxCount={inboxCount}
        onSignOut={() => void handleSignOut()}
      >
        {children}
      </AdminAuthedShell>
    </Suspense>
  );
}
