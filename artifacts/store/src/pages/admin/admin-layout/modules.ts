import {
  LayoutDashboard, ScanLine, ShoppingCart, Package, Boxes, Landmark, Users, Store, Settings2, Bell, History, TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { isStaffAllowedAdminPath } from "./nav";

/**
 * NAV-1 (docs/design-notes/nav-1-admin-modules.md): the admin menu as modules whose pages are tabs. Every screen
 * that lists modules or tabs (sidebar, phone bar, "More" sheet, Ctrl K, module header) reads this map; none
 * hard-codes a list. MOD-1 will pass the store's enabled modules to visibleModules.
 */
export type ModuleKey = "today" | "till" | "orders" | "products" | "stock" | "money" | "customers" | "storefront" | "settings";

/** Waiting-work counts from GET /admin/inbox (needs_you). */
export type NeedsYouKey = "counter_needs_owner" | "orders_pending" | "low_stock" | "holds_overdue" | "reviews_pending";

export interface NavTab {
  href: string;
  labelKey: string;
  adminOnly?: true;
  /** Other path prefixes this tab owns (pages reached from inside it). */
  also?: readonly string[];
  badge?: NeedsYouKey;
}

export interface NavModule {
  key: ModuleKey;
  labelKey: string;
  icon: LucideIcon;
  tabs: readonly NavTab[];
  /** The module's main action in its header. */
  action?: { labelKey: string; href: string };
  badge?: NeedsYouKey;
  /** Settings: at the bottom of the sidebar, apart from the modules. */
  pinned?: true;
}

export const MODULES: readonly NavModule[] = [
  { key: "today", labelKey: "Admin.Nav.dashboard", icon: LayoutDashboard, tabs: [
    { href: "/admin", labelKey: "Admin.Nav.dashboard", adminOnly: true },
  ] },
  { key: "till", labelKey: "Admin.Nav.counter", icon: ScanLine,
    action: { labelKey: "Admin.Nav.actionNewSale", href: "/admin/counter" }, tabs: [
      { href: "/admin/counter", labelKey: "Admin.Nav.tabSell" },
      { href: "/admin/counter/sales", labelKey: "Admin.Counter.salesLink" },
    ] },
  { key: "orders", labelKey: "Admin.Nav.orders", icon: ShoppingCart, badge: "orders_pending",
    action: { labelKey: "Admin.OrderDesk.newOrder", href: "/admin/orders/new" }, tabs: [
      { href: "/admin/orders", labelKey: "Admin.Nav.orders" },
      { href: "/admin/reservations", labelKey: "Admin.Nav.reservations", badge: "holds_overdue" },
      { href: "/admin/returns", labelKey: "Admin.Nav.returns" },
      { href: "/admin/courier-units", labelKey: "Admin.Nav.courierUnits" },
    ] },
  { key: "products", labelKey: "Admin.Nav.products", icon: Package,
    action: { labelKey: "Admin.Products.newProduct", href: "/admin/products/new" }, tabs: [
      { href: "/admin/products", labelKey: "Admin.Nav.products", adminOnly: true },
      { href: "/admin/categories", labelKey: "Admin.Nav.categories", adminOnly: true },
      { href: "/admin/brands", labelKey: "Admin.Nav.brands", adminOnly: true },
      { href: "/admin/gift-boxes", labelKey: "Admin.Nav.giftBoxes" },
    ] },
  { key: "stock", labelKey: "Admin.Nav.inventory", icon: Boxes,
    action: { labelKey: "Admin.Receipts.newReceipt", href: "/admin/receipts" }, tabs: [
      { href: "/admin/inventory", labelKey: "Admin.Nav.tabStock" },
      { href: "/admin/receipts", labelKey: "Admin.Nav.receipts", adminOnly: true },
      { href: "/admin/stocktakes", labelKey: "Admin.Nav.stocktakes" },
      { href: "/admin/inventory/reorder", labelKey: "Admin.Nav.reorder", adminOnly: true, badge: "low_stock" },
      { href: "/admin/suppliers", labelKey: "Admin.Nav.suppliers", adminOnly: true },
      { href: "/admin/reports/losses", labelKey: "Admin.Nav.lossReport", adminOnly: true },
    ] },
  { key: "money", labelKey: "Admin.Nav.money", icon: Landmark, tabs: [
    { href: "/admin/money", labelKey: "Admin.Nav.tabSummary", adminOnly: true },
    { href: "/admin/cash", labelKey: "Admin.Nav.cash" },
    { href: "/admin/cash/courier", labelKey: "Admin.Nav.cashCourier" },
    { href: "/admin/counter/debts", labelKey: "Admin.Nav.counterDebts", also: ["/admin/counter/customers"] },
    { href: "/admin/reports", labelKey: "Admin.Nav.tabReports", adminOnly: true, also: ["/admin/margins"] },
  ] },
  { key: "customers", labelKey: "Admin.Nav.customers", icon: Users, tabs: [
    { href: "/admin/users", labelKey: "Admin.Nav.customers", adminOnly: true },
    { href: "/admin/coupons", labelKey: "Admin.Nav.coupons", adminOnly: true },
    { href: "/admin/comments", labelKey: "Admin.Nav.comments", adminOnly: true, badge: "reviews_pending" },
  ] },
  { key: "storefront", labelKey: "Admin.Nav.storefront", icon: Store, tabs: [
    { href: "/admin/banners", labelKey: "Admin.Nav.banners", adminOnly: true },
    { href: "/admin/pages", labelKey: "Admin.Nav.pages", adminOnly: true },
  ] },
  { key: "settings", labelKey: "Admin.Nav.settings", icon: Settings2, pinned: true, tabs: [
    { href: "/admin/settings", labelKey: "Admin.Nav.tabStore", adminOnly: true },
    { href: "/admin/plan", labelKey: "Admin.Nav.plan", adminOnly: true },
    { href: "/admin/audit", labelKey: "Admin.Nav.audit", adminOnly: true },
  ] },
];

export const ALL_MODULES: readonly ModuleKey[] = MODULES.map((m) => m.key);

/** Pages that left the menu but stay findable in Ctrl K. */
export const PALETTE_EXTRAS: readonly (NavTab & { icon: LucideIcon })[] = [
  { href: "/admin/notifications", labelKey: "Admin.Nav.notifications", icon: Bell },
  { href: "/admin/cash/history", labelKey: "Admin.Nav.cashHistory", icon: History, adminOnly: true },
  { href: "/admin/margins", labelKey: "Admin.Nav.margins", icon: TrendingUp, adminOnly: true },
];

/** Today's rule, unchanged: the owner sees everything; anyone else what is not owner-only and the page gate allows. */
export function canSee(role: string | null, item: { href: string; adminOnly?: true }): boolean {
  if (role === "admin") return true;
  return !item.adminOnly && isStaffAllowedAdminPath(item.href);
}

/** The modules a role sees, each with only its visible tabs; a module with none is dropped. */
export function visibleModules(role: string | null, enabled: readonly ModuleKey[] = ALL_MODULES): NavModule[] {
  return MODULES.filter((m) => enabled.includes(m.key))
    .map((m) => ({
      ...m,
      tabs: m.tabs.filter((tab) => canSee(role, tab)),
      action: m.action && canSee(role, m.action) ? m.action : undefined,
    }))
    .filter((m) => m.tabs.length > 0);
}

/** Where a module's menu link goes: its first visible tab. */
export function moduleHref(module: NavModule): string {
  return module.tabs[0].href;
}

/** A path without its query or hash and without one trailing slash ("/" stays "/"). */
export function routePath(location: string): string {
  const path = location.split(/[?#]/)[0];
  return path.length > 1 ? path.replace(/\/$/, "") : path;
}

function owns(prefix: string, location: string): boolean {
  if (prefix === "/admin") return location === prefix;
  return location === prefix || location.startsWith(`${prefix}/`);
}

/**
 * The module and tab that own a path: the longest tab href or `also` prefix that is the path or a parent of it,
 * so /admin/counter/debts is Money › Debts, not Till, and /admin/reports/losses is Stock, not Money › Reports.
 */
export function activeRoute(
  location: string,
  modules: readonly NavModule[] = MODULES,
): { module: NavModule; tab: NavTab } | null {
  const path = routePath(location);
  let best: { module: NavModule; tab: NavTab; length: number } | null = null;
  for (const module of modules) {
    for (const tab of module.tabs) {
      for (const prefix of [tab.href, ...(tab.also ?? [])]) {
        if (owns(prefix, path) && (!best || prefix.length > best.length)) best = { module, tab, length: prefix.length };
      }
    }
  }
  return best && { module: best.module, tab: best.tab };
}

/** The active module and tab for a role: activeRoute over the modules that role sees. */
export function activeRouteFor(location: string, role: string | null) {
  return activeRoute(location, visibleModules(role));
}
