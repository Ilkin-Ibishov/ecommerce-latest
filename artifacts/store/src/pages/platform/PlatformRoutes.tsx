import { Suspense, type ReactNode } from "react";
import { Switch, Route, Redirect } from "wouter";
import { lazyPage as lazy } from "@/lib/lazy-page";
import { SettingsProvider } from "@/lib/settings/context";
import { ThemeApplier } from "@/lib/settings/ThemeApplier";
import { I18nProvider } from "@/lib/i18n/context";
import { PlatformAuthProvider, usePlatformAuth } from "@/lib/platform/context";
import { PlatformShell } from "@/components/platform/PlatformShell";
import { PageFallback, RouteSuspense } from "@/components/RouteSuspense";

const StoreDashboardPage = lazy(() => import("@/pages/platform/StoreDashboardPage"));
const CreateStorePage = lazy(() => import("@/pages/platform/CreateStorePage"));
const StoreDetailPage = lazy(() => import("@/pages/platform/StoreDetailPage"));
const PlansPage = lazy(() => import("@/pages/platform/PlansPage"));
const BillingPage = lazy(() => import("@/pages/platform/BillingPage"));
const PlanPaymentsPage = lazy(() => import("@/pages/platform/PlanPaymentsPage"));
const AnalyticsPage = lazy(() => import("@/pages/platform/AnalyticsPage"));
const PlatformLoginPage = lazy(() => import("@/pages/platform/PlatformLoginPage"));

function PlatformLayout({ children }: { children: ReactNode }) {
  const { signOut, user } = usePlatformAuth();
  return (
    <SettingsProvider>
      <ThemeApplier />
      <I18nProvider locale="en" includeAdmin>
        <PlatformShell onSignOut={user ? () => void signOut() : undefined}>
          <RouteSuspense>{children}</RouteSuspense>
        </PlatformShell>
      </I18nProvider>
    </SettingsProvider>
  );
}

function PlatformAuthGuard({ children }: { children: ReactNode }) {
  const { user, loading, serverSessionReady } = usePlatformAuth();

  if (loading) {
    return <PageFallback />;
  }

  // The sign-in screen is Azerbaijani; the signed-in console (PlatformLayout) is English.
  if (!user || !serverSessionReady) {
    return (
      <I18nProvider locale="az" includeAdmin>
        <Suspense fallback={<PageFallback />}>
          <PlatformLoginPage />
        </Suspense>
      </I18nProvider>
    );
  }

  return <>{children}</>;
}

/** Lazy-loaded super-admin platform console routes and auth provider. */
export default function PlatformRoutes() {
  return (
    <PlatformAuthProvider>
      <PlatformAuthGuard>
        <PlatformLayout>
          <Switch>
            <Route path="/platform" component={StoreDashboardPage} />
            <Route path="/platform/stores/new" component={CreateStorePage} />
            <Route path="/platform/stores/:id">{() => <StoreDetailPage />}</Route>
            <Route path="/platform/plans" component={PlansPage} />
            <Route path="/platform/billing" component={BillingPage} />
            <Route path="/platform/plan-payments" component={PlanPaymentsPage} />
            <Route path="/platform/analytics" component={AnalyticsPage} />
            <Route>{() => <Redirect to="/platform" />}</Route>
          </Switch>
        </PlatformLayout>
      </PlatformAuthGuard>
    </PlatformAuthProvider>
  );
}
