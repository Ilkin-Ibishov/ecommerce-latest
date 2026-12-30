/** The most opened admin pages: their chunk is fetched while the session is still being checked. */
const PAGES: Readonly<Record<string, () => Promise<unknown>>> = {
  "/admin": () => import("@/pages/admin/DashboardPage"),
  "/admin/orders": () => import("@/pages/admin/OrdersPage"),
  "/admin/products": () => import("@/pages/admin/ProductsPage"),
  "/admin/inventory": () => import("@/pages/admin/InventoryPage"),
  "/admin/counter": () => import("@/pages/admin/CounterPage"),
  "/admin/money": () => import("@/pages/admin/MoneyPage"),
};

export function preloadAdminPage(pathname: string): void {
  // The same chunk the route loads later; a failure here is left to the route, which retries and reports it.
  void PAGES[pathname.replace(/(.)\/+$/, "$1")]?.().catch(() => undefined);
}
