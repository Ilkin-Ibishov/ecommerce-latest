import {
  LayoutDashboard, ScanLine, ShoppingCart, Package, Boxes, Landmark, Users, Store, Settings2, Bell, History, UserCog,
  type LucideIcon,
} from "lucide-react";
import { LEGACY_HIDDEN_FOR_STAFF, isOwner, permits, type AdminAccess } from "@/lib/admin-access";

/**
 * NAV-1 (docs/archive/design-notes/nav-1-admin-modules.md): the admin menu as modules whose pages are tabs. Every screen
 * that lists modules or tabs (sidebar, phone bar, "More" sheet, Ctrl K, module header) reads this map; none
 * hard-codes a list. MOD-1 will pass the store's enabled modules to visibleModules.
 */
export type ModuleKey =
  "today" | "till" | "orders" | "products" | "stock" | "money" | "customers" | "storefront" | "team" | "settings";

/** Waiting-work counts from GET /admin/inbox (needs_you). */
export type NeedsYouKey = "counter_needs_owner" | "orders_pending" | "low_stock" | "holds_overdue" | "reviews_pending";

/**
 * #541 (rbac-v1.md §9.5): who sees a tab, action or page. `perm` is a registry expression ("a|b" any of, "a+b" all
 * of) with the same keys as the routes the screen reads; `owner` marks the owner-only screens of §4.4. Neither:
 * any team member.
 */
export interface NavGate {
  perm?: string;
  owner?: true;
}

export interface NavTab extends NavGate {
  href: string;
  labelKey: string;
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
  action?: NavGate & { labelKey: string; href: string };
  badge?: NeedsYouKey;
  /** Settings: at the bottom of the sidebar, apart from the modules. */
  pinned?: true;
}

/** The list of receipts with the new receipt form already open (ReceiptsPage reads `new`). */
export const NEW_RECEIPT_HREF = "/admin/receipts?new=1";

export const MODULES: readonly NavModule[] = [
  { key: "today", labelKey: "Admin.Nav.dashboard", icon: LayoutDashboard, tabs: [
    { href: "/admin", labelKey: "Admin.Nav.dashboard", perm: "money.view" },
  ] },
  { key: "till", labelKey: "Admin.Nav.counter", icon: ScanLine,
    action: { labelKey: "Admin.Nav.actionNewSale", href: "/admin/counter", perm: "counter.manage" }, tabs: [
      { href: "/admin/counter", labelKey: "Admin.Nav.tabSell", perm: "counter.view" },
      { href: "/admin/counter/sales", labelKey: "Admin.Counter.salesLink", perm: "counter.view", also: ["/admin/counter/receipt"] },
    ] },
  { key: "orders", labelKey: "Admin.Nav.orders", icon: ShoppingCart, badge: "orders_pending",
    action: { labelKey: "Admin.OrderDesk.newOrder", href: "/admin/orders/new", perm: "orders.manage" }, tabs: [
      { href: "/admin/orders", labelKey: "Admin.Nav.orders", perm: "orders.view" },
      { href: "/admin/reservations", labelKey: "Admin.Nav.reservations", perm: "orders.view|counter.view", badge: "holds_overdue" },
      { href: "/admin/returns", labelKey: "Admin.Nav.returns", perm: "orders.view|counter.view" },
      { href: "/admin/courier-units", labelKey: "Admin.Nav.courierUnits", perm: "orders.view" },
      { href: "/admin/reports", labelKey: "Admin.Nav.tabReports", perm: "money.view" },
    ] },
  { key: "products", labelKey: "Admin.Nav.products", icon: Package,
    action: { labelKey: "Admin.Products.newProduct", href: "/admin/products/new", perm: "products.manage" }, tabs: [
      { href: "/admin/products", labelKey: "Admin.Nav.products", perm: "products.view" },
      { href: "/admin/categories", labelKey: "Admin.Nav.categories", perm: "products.manage|stock.manage" },
      { href: "/admin/brands", labelKey: "Admin.Nav.brands", perm: "products.view" },
      { href: "/admin/gift-boxes", labelKey: "Admin.Nav.giftBoxes", perm: "stock.view" },
    ] },
  { key: "stock", labelKey: "Admin.Nav.inventory", icon: Boxes,
    action: { labelKey: "Admin.Receipts.newReceipt", href: NEW_RECEIPT_HREF, perm: "stock.manage" }, tabs: [
      { href: "/admin/inventory", labelKey: "Admin.Nav.tabStock", perm: "stock.view" },
      { href: "/admin/receipts", labelKey: "Admin.Nav.receipts", perm: "stock.view" },
      { href: "/admin/stocktakes", labelKey: "Admin.Nav.stocktakes", perm: "stock.view" },
      { href: "/admin/inventory/reorder", labelKey: "Admin.Nav.reorder", perm: "stock.adjust", badge: "low_stock" },
      { href: "/admin/suppliers", labelKey: "Admin.Nav.suppliers", perm: "stock.view" },
      { href: "/admin/reports/losses", labelKey: "Admin.Nav.lossReport", perm: "money.view" },
    ] },
  { key: "money", labelKey: "Admin.Nav.money", icon: Landmark, tabs: [
    { href: "/admin/money", labelKey: "Admin.Nav.tabSummary", perm: "money.view" },
    { href: "/admin/cash", labelKey: "Admin.Nav.cash", perm: "counter.view" },
    // Pul v2 (docs/design-notes/pul-v2.md): one tab for money that is the shop's but not in hand yet. The courier
    // hand-over and the debt list stay as pages under it.
    { href: "/admin/money/receivable", labelKey: "Admin.Nav.receivable", perm: "counter.view",
      also: ["/admin/cash/courier", "/admin/counter/debts", "/admin/counter/customers"] },
    // Pul v2: "Qazanc" answers the period's profit in sentences; the per-product margins page sits under it.
    { href: "/admin/money/profit", labelKey: "Admin.Nav.profit", perm: "money.view", also: ["/admin/margins"] },
  ] },
  { key: "customers", labelKey: "Admin.Nav.customers", icon: Users, tabs: [
    { href: "/admin/users", labelKey: "Admin.Nav.customers", perm: "customers.view" },
    { href: "/admin/coupons", labelKey: "Admin.Nav.coupons", perm: "coupons.view" },
    { href: "/admin/comments", labelKey: "Admin.Nav.comments", perm: "reviews.moderate", badge: "reviews_pending" },
  ] },
  { key: "storefront", labelKey: "Admin.Nav.storefront", icon: Store, tabs: [
    { href: "/admin/banners", labelKey: "Admin.Nav.banners", perm: "storefront.view" },
    { href: "/admin/pages", labelKey: "Admin.Nav.pages", perm: "storefront.view" },
  ] },
  // #542 (§9.5, U1): the team and its roles. Both tabs need employees.view; what each control needs is decided on the
  // page (employees.manage for members, the owner and the role editor flag for roles, §11.1, §14.3).
  { key: "team", labelKey: "Admin.Nav.team", icon: UserCog, tabs: [
    { href: "/admin/team", labelKey: "Admin.Nav.teamMembers", perm: "employees.view" },
    { href: "/admin/team/roles", labelKey: "Admin.Nav.teamRoles", perm: "employees.view" },
  ] },
  { key: "settings", labelKey: "Admin.Nav.settings", icon: Settings2, pinned: true, tabs: [
    { href: "/admin/settings", labelKey: "Admin.Nav.tabStore", owner: true },
    { href: "/admin/plan", labelKey: "Admin.Nav.plan", owner: true },
    { href: "/admin/domain", labelKey: "Admin.Nav.domain", owner: true },
    { href: "/admin/audit", labelKey: "Admin.Nav.audit", owner: true },
  ] },
];

export const ALL_MODULES: readonly ModuleKey[] = MODULES.map((m) => m.key);

/** Pages that left the menu but stay findable in Ctrl K. */
export const PALETTE_EXTRAS: readonly (NavTab & { icon: LucideIcon })[] = [
  { href: "/admin/notifications", labelKey: "Admin.Nav.notifications", icon: Bell },
  { href: "/admin/cash/history", labelKey: "Admin.Nav.cashHistory", icon: History, perm: "money.view" },
];

/**
 * Pages below a tab that need a stronger key than the tab itself (they only exist to call that route), so a
 * typed address does not open a form the API would refuse.
 */
export const PAGE_GATES: readonly (NavGate & { href: string })[] = [
  { href: "/admin/products/new", perm: "products.manage" },
  { href: "/admin/products/import", perm: "products.manage" },
  { href: "/admin/orders/new", perm: "orders.manage" },
  { href: "/admin/returns/new", perm: "orders.manage|counter.manage" },
  { href: "/admin/pages/new", perm: "storefront.manage" },
  // S3: creating a role (template picker and the new-role editor) is the owner's.
  { href: "/admin/team/roles/new", owner: true },
];

/** §9.5: the owner sees everything; anyone else what the item's expression allows. */
export function canSee(access: AdminAccess, item: NavGate & { href: string }): boolean {
  if (isOwner(access)) return true;
  if (access.role !== "staff" || item.owner) return false;
  // Old API (no /admin/me): keep today's seller menu; BA-1 screens open only with store roles.
  if (access.legacy && LEGACY_HIDDEN_FOR_STAFF.some((prefix) => owns(prefix, routePath(item.href)))) return false;
  return item.perm === undefined || permits(access, item.perm);
}

/** The modules a user sees, each with only its visible tabs; a module with none is dropped. */
export function visibleModules(access: AdminAccess, enabled: readonly ModuleKey[] = ALL_MODULES): NavModule[] {
  return MODULES.filter((m) => enabled.includes(m.key))
    .map((m) => ({
      ...m,
      tabs: m.tabs.filter((tab) => canSee(access, tab)),
      action: m.action && canSee(access, m.action) ? m.action : undefined,
    }))
    .filter((m) => m.tabs.length > 0);
}

/** Where the admin opens for a user: the first visible module (the owner's Today, a seller's till). */
export function firstVisibleHref(access: AdminAccess): string | null {
  const first = visibleModules(access)[0];
  return first ? moduleHref(first) : null;
}

/**
 * Whether a typed or linked admin address may open: the gate of the most specific tab, extra page or page gate
 * that owns it. An address nothing owns stays the owner's.
 */
export function canOpen(access: AdminAccess, location: string): boolean {
  if (isOwner(access)) return true;
  const path = routePath(location);
  let best: { gate: NavGate & { href: string }; length: number } | null = null;
  const gates: (NavGate & { href: string; also?: readonly string[] })[] = [
    ...MODULES.flatMap((m) => [...m.tabs]), ...PALETTE_EXTRAS, ...PAGE_GATES,
  ];
  for (const gate of gates) {
    for (const prefix of [gate.href, ...(gate.also ?? [])]) {
      if (owns(prefix, path) && (!best || prefix.length > best.length)) best = { gate, length: prefix.length };
    }
  }
  return best !== null && canSee(access, { ...best.gate, href: path });
}

/** Every permission key a menu item names (tests keep them inside the catalog). */
export function gateExpressions(): string[] {
  const all: NavGate[] = [
    ...MODULES.flatMap((m) => [...m.tabs, ...(m.action ? [m.action] : [])]), ...PALETTE_EXTRAS, ...PAGE_GATES,
  ];
  return all.flatMap((g) => (g.perm ? [g.perm] : []));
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
 * so /admin/counter/debts is Money › Debts, not Till, and /admin/reports/losses is Stock, not Orders › Report.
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

/** The active module and tab for a user: activeRoute over the modules that user sees. */
export function activeRouteFor(location: string, access: AdminAccess) {
  return activeRoute(location, visibleModules(access));
}
