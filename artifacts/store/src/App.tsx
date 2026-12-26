import { StoreHostGate } from "@/components/StoreHostGate";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { PostHogPageview } from "@/components/PostHogPageview";
import { Switch, Route, Router as WouterRouter, Redirect, useLocation } from "wouter";
import { useEffect, Suspense } from "react";
import { lazyPage as lazy } from "@/lib/lazy-page";
import NotFound from "@/pages/not-found";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Toaster } from "@/components/ui/toaster";
import { CartProvider } from "@/lib/cart/context";
import { StorefrontAuthProvider } from "@/lib/auth/storefront-auth";
import { I18nProvider } from "@/lib/i18n/context";
import { SettingsProvider } from "@/lib/settings/context";
import { ThemeApplier } from "@/lib/settings/ThemeApplier";
import { DesignScope } from "@/components/design/DesignScope";
import { StorefrontThemeScope } from "@/components/design/StorefrontThemeScope";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { D_CONTAINER } from "@/lib/design/d-classes";
import StorefrontHeader from "@/components/storefront/Header";
import StorefrontFooter from "@/components/storefront/Footer";
import { CartLoadNotice } from "@/components/storefront/CartLoadNotice";

// ─── Home + Policies: keep synchronous on the landing path ───────────────────
import HomePage from "@/pages/storefront/HomePage";
import { DeliveryPage, ReturnsPage, TermsPage } from "@/pages/storefront/PoliciesPage";

// ─── Storefront pages (lazy — only loaded when route is visited) ─────────────
const ProductsPage = lazy(() => import("@/pages/storefront/ProductsPage"));
const ProductPage = lazy(() => import("@/pages/storefront/ProductPage"));
const CategoriesPage = lazy(() => import("@/pages/storefront/CategoriesPage"));
const CategoryPage = lazy(() => import("@/pages/storefront/CategoryPage"));
const SearchPage = lazy(() => import("@/pages/storefront/SearchPage"));
const CheckoutPage = lazy(() => import("@/pages/storefront/CheckoutPage"));
const ProfilePage = lazy(() => import("@/pages/storefront/ProfilePage"));
const WishlistPage = lazy(() => import("@/pages/storefront/WishlistPage"));
const CmsPage = lazy(() => import("@/pages/storefront/CmsPage"));
const OrderTrackingPage = lazy(() => import("@/pages/storefront/OrderTrackingPage"));

// ─── Admin pages (lazy — entire admin chunk only fetched for /admin routes) ──
const AdminLayout = lazy(() => import("@/pages/admin/AdminLayout"));
const AdminSetupPage = lazy(() => import("@/pages/admin/AdminSetupPage"));
const DashboardPage = lazy(() => import("@/pages/admin/DashboardPage"));
const AdminProductsPage = lazy(() => import("@/pages/admin/ProductsPage"));
const AdminInventoryPage = lazy(() => import("@/pages/admin/InventoryPage"));
const AdminProductImportPage = lazy(() => import("@/pages/admin/ProductImportPage"));
const AdminReorderPage = lazy(() => import("@/pages/admin/ReorderPage"));
const AdminSuppliersPage = lazy(() => import("@/pages/admin/SuppliersPage"));
const AdminPlanPage = lazy(() => import("@/pages/admin/PlanPage"));
const AdminDomainPage = lazy(() => import("@/pages/admin/DomainPage"));
const AdminReceiptsPage = lazy(() => import("@/pages/admin/ReceiptsPage"));
const AdminReceiptDetailPage = lazy(() => import("@/pages/admin/ReceiptDetailPage"));
const AdminMarginReportPage = lazy(() => import("@/pages/admin/MarginReportPage"));
const AdminReportsPage = lazy(() => import("@/pages/admin/ReportsPage"));
const AdminLossReportPage = lazy(() => import("@/pages/admin/LossReportPage"));
const AdminStocktakesPage = lazy(() => import("@/pages/admin/StocktakesPage"));
const StocktakeCountPage = lazy(() => import("@/pages/admin/StocktakeCountPage"));
const StocktakeVariancePage = lazy(() => import("@/pages/admin/StocktakeVariancePage"));
const ProductFormPage = lazy(() => import("@/pages/admin/ProductFormPage"));
const AdminOrdersPage = lazy(() => import("@/pages/admin/OrdersPage"));
const OrderDetailPage = lazy(() => import("@/pages/admin/OrderDetailPage"));
const GiftPrintPage = lazy(() => import("@/pages/admin/GiftPrintPage"));
const NewOrderPage = lazy(() => import("@/pages/admin/NewOrderPage"));
const AdminCouponsPage = lazy(() => import("@/pages/admin/CouponsPage"));
const AdminCategoriesPage = lazy(() => import("@/pages/admin/CategoriesPage"));
const AdminCommentsPage = lazy(() => import("@/pages/admin/CommentsPage"));
const AdminAuditPage = lazy(() => import("@/pages/admin/AuditPage"));
const BannersPage = lazy(() => import("@/pages/admin/BannersPage"));
const BrandsPage = lazy(() => import("@/pages/admin/BrandsPage"));
const AdminUsersPage = lazy(() => import("@/pages/admin/UsersPage"));
const AdminSettingsPage = lazy(() => import("@/pages/admin/SettingsPage"));
const AdminTeamPage = lazy(() => import("@/pages/admin/TeamPage"));
const AdminTeamRolesPage = lazy(() => import("@/pages/admin/TeamRolesPage"));
const AdminTeamRoleEditorPage = lazy(() => import("@/pages/admin/TeamRoleEditorPage"));
const AdminPagesPage = lazy(() => import("@/pages/admin/PagesPage"));
const PageEditorPage = lazy(() => import("@/pages/admin/PageEditorPage"));
const NotificationCenterPage = lazy(() => import("@/pages/admin/NotificationCenterPage"));
const AdminReservationsPage = lazy(() => import("@/pages/admin/ReservationsPage"));
const AdminCourierUnitsPage = lazy(() => import("@/pages/admin/CourierUnitsPage"));
const AdminCounterPage = lazy(() => import("@/pages/admin/CounterPage"));
const AdminCounterSalesPage = lazy(() => import("@/pages/admin/CounterSalesPage"));
const AdminCounterReceiptPage = lazy(() => import("@/pages/admin/CounterReceiptPage"));
const AdminCounterDebtsPage = lazy(() => import("@/pages/admin/CounterDebtsPage"));
const AdminCashBoxPage = lazy(() => import("@/pages/admin/CashBoxPage"));
const AdminMoneyPage = lazy(() => import("@/pages/admin/MoneyPage"));
const AdminReceivablePage = lazy(() => import("@/pages/admin/ReceivablePage"));
const AdminProfitPage = lazy(() => import("@/pages/admin/ProfitPage"));
const AdminCashHistoryPage = lazy(() => import("@/pages/admin/CashHistoryPage"));
const AdminCourierHandoverPage = lazy(() => import("@/pages/admin/CourierHandoverPage"));
const AdminCounterCustomerPage = lazy(() => import("@/pages/admin/CounterCustomerPage"));
const AdminGiftBoxesPage = lazy(() => import("@/pages/admin/GiftBoxesPage"));
const AdminGiftBoxPage = lazy(() => import("@/pages/admin/GiftBoxPage"));
const AdminReturnsPage = lazy(() => import("@/pages/admin/ReturnsPage"));
const AdminNewReturnPage = lazy(() => import("@/pages/admin/NewReturnPage"));
const AdminReturnPage = lazy(() => import("@/pages/admin/ReturnPage"));

// ─── Platform pages (lazy — super-admin only) ────────────────────────────────
const StoreDashboardPage = lazy(() => import("@/pages/platform/StoreDashboardPage"));
const CreateStorePage = lazy(() => import("@/pages/platform/CreateStorePage"));
const StoreDetailPage = lazy(() => import("@/pages/platform/StoreDetailPage"));
const PlansPage = lazy(() => import("@/pages/platform/PlansPage"));
const BillingPage = lazy(() => import("@/pages/platform/BillingPage"));
const PlanPaymentsPage = lazy(() => import("@/pages/platform/PlanPaymentsPage"));
const AnalyticsPage = lazy(() => import("@/pages/platform/AnalyticsPage"));
const PlatformLoginPage = lazy(() => import("@/pages/platform/PlatformLoginPage"));
import { PlatformAuthProvider, usePlatformAuth } from "@/lib/platform/context";
import { PlatformShell } from "@/components/platform/PlatformShell";

const queryClient = new QueryClient();
const LOCALES = ["az", "ru", "en"];

// ─── Shared loading fallback (Design D: silent for 300 ms, then calm skeleton) ─
function PageFallback() {
  const show = useDelayedFlag(true, 300);
  if (!show) return <div className="min-h-[100dvh]" aria-busy="true" />;
  return (
    <div className={`${D_CONTAINER} py-8 space-y-6`} aria-busy="true">
      <div className="d-skeleton h-8 w-48 bg-muted rounded-xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="d-skeleton h-28 bg-muted rounded-xl" />
        <div className="d-skeleton h-28 bg-muted rounded-xl" />
        <div className="d-skeleton h-28 bg-muted rounded-xl" />
        <div className="d-skeleton h-28 bg-muted rounded-xl" />
      </div>
      <div className="d-skeleton h-64 w-full bg-muted rounded-xl" />
    </div>
  );
}

function ScrollToTop() {
  const [location] = useLocation();

  // Disable browser's automatic scroll restoration so our manual scrollTo works
  useEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location]);
  return null;
}

function RouteSuspense({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  return (
    <AppErrorBoundary resetKey={location}>
      <Suspense fallback={<PageFallback />}>
        {children}
      </Suspense>
    </AppErrorBoundary>
  );
}

function StorefrontLayout({ locale, children }: { locale: string; children: React.ReactNode }) {
  return (
    <SettingsProvider>
      <ThemeApplier />
      <DesignScope />
      <StorefrontThemeScope />
      <I18nProvider locale={locale}>
        <CartLoadNotice />
        <div className="min-h-screen flex flex-col w-full max-w-full overflow-x-clip">
          <StorefrontHeader locale={locale} />
          <main className="min-h-[100dvh] flex-1 w-full max-w-full overflow-x-clip">
            <RouteSuspense>{children}</RouteSuspense>
          </main>
          <StorefrontFooter locale={locale} />
        </div>
      </I18nProvider>
    </SettingsProvider>
  );
}

/** A bare stocktake address opens what the user may see: the review with stock.adjust (#541), else the blind count. */
function StocktakeEntry({ id }: { id: string }) {
  const { can, loading } = useAdminRole();
  return loading ? <PageFallback /> : <Redirect to={`/admin/stocktakes/${id}/${can("stock.adjust") ? "review" : "count"}`} replace />;
}

function AdminRoutes() {
  return (
    <RouteSuspense>
      <AdminLayout>
        <RouteSuspense>
          <Switch>
            <Route path="/admin" component={DashboardPage} />
            <Route path="/admin/products/import" component={AdminProductImportPage} />
            <Route path="/admin/products/new">{() => <ProductFormPage />}</Route>
            <Route path="/admin/products/:id/edit">{(params) => <ProductFormPage productId={params.id} />}</Route>
            <Route path="/admin/products" component={AdminProductsPage} />
            <Route path="/admin/inventory/reorder" component={AdminReorderPage} />
            <Route path="/admin/inventory" component={AdminInventoryPage} />
            <Route path="/admin/reservations" component={AdminReservationsPage} />
            <Route path="/admin/courier-units" component={AdminCourierUnitsPage} />
            <Route path="/admin/counter" component={AdminCounterPage} />
            <Route path="/admin/counter/sales" component={AdminCounterSalesPage} />
            <Route path="/admin/counter/receipt/:id" component={AdminCounterReceiptPage} />
            <Route path="/admin/counter/debts" component={AdminCounterDebtsPage} />
            <Route path="/admin/cash" component={AdminCashBoxPage} />
            <Route path="/admin/cash/history" component={AdminCashHistoryPage} />
            <Route path="/admin/cash/courier" component={AdminCourierHandoverPage} />
            <Route path="/admin/money" component={AdminMoneyPage} />
            <Route path="/admin/money/receivable" component={AdminReceivablePage} />
            <Route path="/admin/money/profit" component={AdminProfitPage} />
            <Route path="/admin/counter/customers/:id">{(params) => <AdminCounterCustomerPage id={params.id} />}</Route>
            <Route path="/admin/gift-boxes" component={AdminGiftBoxesPage} />
            <Route path="/admin/gift-boxes/:id">{(params) => <AdminGiftBoxPage id={params.id} />}</Route>
            <Route path="/admin/returns" component={AdminReturnsPage} />
            <Route path="/admin/returns/new" component={AdminNewReturnPage} />
            <Route path="/admin/returns/:id">{(params) => <AdminReturnPage id={params.id} />}</Route>
            <Route path="/admin/stocktakes/:id/count">{(params) => <StocktakeCountPage id={params.id} />}</Route>
            <Route path="/admin/stocktakes/:id/review">{(params) => <StocktakeVariancePage id={params.id} />}</Route>
            <Route path="/admin/stocktakes/:id">{(params) => <StocktakeEntry id={params.id} />}</Route>
            <Route path="/admin/stocktakes" component={AdminStocktakesPage} />
            <Route path="/admin/receipts/:id">{(params) => <AdminReceiptDetailPage key={params.id} id={params.id} />}</Route>
            <Route path="/admin/receipts" component={AdminReceiptsPage} />
            <Route path="/admin/suppliers" component={AdminSuppliersPage} />
            <Route path="/admin/margins" component={AdminMarginReportPage} />
            <Route path="/admin/reports" component={AdminReportsPage} />
            <Route path="/admin/reports/losses" component={AdminLossReportPage} />
            <Route path="/admin/orders/new" component={NewOrderPage} />
            <Route path="/admin/orders/:id/gift-print">{(params) => <GiftPrintPage id={params.id} />}</Route>
            <Route path="/admin/orders/:id">{(params) => <OrderDetailPage id={params.id} />}</Route>
            <Route path="/admin/orders" component={AdminOrdersPage} />
            <Route path="/admin/users" component={AdminUsersPage} />
            <Route path="/admin/coupons" component={AdminCouponsPage} />
            <Route path="/admin/banners" component={BannersPage} />
            <Route path="/admin/brands" component={BrandsPage} />
            <Route path="/admin/categories" component={AdminCategoriesPage} />
            <Route path="/admin/comments" component={AdminCommentsPage} />
            <Route path="/admin/audit" component={AdminAuditPage} />
            <Route path="/admin/plan" component={AdminPlanPage} />
            <Route path="/admin/domain" component={AdminDomainPage} />
            <Route path="/admin/settings" component={AdminSettingsPage} />
            <Route path="/admin/team" component={AdminTeamPage} />
            <Route path="/admin/team/roles" component={AdminTeamRolesPage} />
            <Route path="/admin/team/roles/new">{() => <AdminTeamRoleEditorPage />}</Route>
            <Route path="/admin/team/roles/:id">{(params) => <AdminTeamRoleEditorPage id={params.id} />}</Route>
            <Route path="/admin/notifications" component={NotificationCenterPage} />
            <Route path="/admin/pages/:id/edit">{(params) => <PageEditorPage pageId={params.id} />}</Route>
            <Route path="/admin/pages" component={AdminPagesPage} />
            <Route>{() => <Redirect to="/admin" />}</Route>
          </Switch>
        </RouteSuspense>
      </AdminLayout>
    </RouteSuspense>
  );
}

function StorefrontRoutes({ locale }: { locale: string }) {
  return (
    <StorefrontAuthProvider>
      <StorefrontLayout locale={locale}>
        <Switch>
          <Route path={`/${locale}`}>{() => <HomePage locale={locale} />}</Route>
          <Route path={`/${locale}/products`}>{() => <ProductsPage locale={locale} />}</Route>
          <Route path={`/${locale}/products/:slug`}>{(params) => <ProductPage locale={locale} slug={params.slug} />}</Route>
          <Route path={`/${locale}/categories`}>{() => <CategoriesPage locale={locale} />}</Route>
          <Route path={`/${locale}/categories/:slug`}>{(params) => <CategoryPage locale={locale} slug={params.slug} />}</Route>
          <Route path={`/${locale}/search`}>{() => <SearchPage locale={locale} />}</Route>
          <Route path={`/${locale}/checkout`}>{() => <CheckoutPage locale={locale} />}</Route>
          <Route path={`/${locale}/profile`}>{() => <ProfilePage locale={locale} />}</Route>
          <Route path={`/${locale}/orders/:shortId`}>{(params) => <OrderTrackingPage locale={locale} shortId={params.shortId} />}</Route>
          <Route path={`/${locale}/wishlist`}>{() => <WishlistPage locale={locale} />}</Route>
          <Route path={`/${locale}/policies/delivery`}>{() => <DeliveryPage locale={locale} />}</Route>
          <Route path={`/${locale}/policies/returns`}>{() => <ReturnsPage locale={locale} />}</Route>
          <Route path={`/${locale}/policies/terms`}>{() => <TermsPage locale={locale} />}</Route>
          <Route path={`/${locale}/page/:slug`}>{(params) => <CmsPage locale={locale} slug={params.slug} />}</Route>
          <Route>{() => <NotFound locale={locale} />}</Route>
        </Switch>
      </StorefrontLayout>
    </StorefrontAuthProvider>
  );
}

function PlatformLayout({ children }: { children: React.ReactNode }) {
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

function PlatformAuthGuard({ children }: { children: React.ReactNode }) {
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

function PlatformRoutes() {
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

function Router() {
  return (
    <Switch>
      <Route path="/">{() => <Redirect to="/az" />}</Route>
      <Route path="/platform">{() => <PlatformRoutes />}</Route>
      <Route path="/platform/*">{() => <PlatformRoutes />}</Route>
      <Route path="/admin/setup">{() => <Suspense fallback={<PageFallback />}><AdminSetupPage /></Suspense>}</Route>
      <Route path="/admin">{() => <AdminRoutes />}</Route>
      <Route path="/admin/*">{() => <AdminRoutes />}</Route>
      {LOCALES.map((locale) => [
        <Route key={locale} path={`/${locale}`}>{() => <StorefrontRoutes locale={locale} />}</Route>,
        <Route key={`${locale}-sub`} path={`/${locale}/*`}>{() => <StorefrontRoutes locale={locale} />}</Route>,
      ])}
      <Route>{() => <Redirect to="/az" />}</Route>
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <CartProvider>
        <StoreHostGate>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <ScrollToTop />
            <PostHogPageview />
            <AppErrorBoundary>
              <Router />
            </AppErrorBoundary>
          </WouterRouter>
        </StoreHostGate>
        <Toaster />
      </CartProvider>
    </QueryClientProvider>
  );
}

export default App;
