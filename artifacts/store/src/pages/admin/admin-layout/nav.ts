import {
  LayoutDashboard, Package, Boxes, BookmarkCheck, ClipboardCheck, ShoppingCart, Users, Tag, FolderOpen,
  MessageSquare, FileText, Image, Settings2,
  BookOpen, Award, ScanLine, Gift, Bell, Truck, PackageCheck, TrendingUp, TrendingDown, Undo2, CreditCard, HandCoins,
  Wallet, Bike, History, RotateCcw, Landmark,
  type LucideIcon,
} from "lucide-react";

export function isStaffAllowedAdminPath(path: string): boolean {
  if (path === "/admin/inventory/reorder" || path.startsWith("/admin/inventory/reorder/")) {
    return false;
  }
  // S7: the cash history (closes, movements, courier debt) is the owner's; a seller's count stays blind.
  if (path === "/admin/cash/history" || path.startsWith("/admin/cash/history/")) {
    return false;
  }
  return (
    path === "/admin/inventory" ||
    path.startsWith("/admin/counter") ||
    path.startsWith("/admin/reservations") ||
    path.startsWith("/admin/courier-units") ||
    path === "/admin/cash" ||
    path.startsWith("/admin/cash/") ||
    path.startsWith("/admin/stocktakes") ||
    // S13: sellers confirm and damage gift box batches; owner-only controls are hidden on the pages.
    path === "/admin/gift-boxes" ||
    path.startsWith("/admin/gift-boxes/") ||
    // S11: sellers record returns; the owner approves them.
    path === "/admin/returns" ||
    path.startsWith("/admin/returns/") ||
    path.startsWith("/admin/notifications") ||
    // S9: sellers take phone and WhatsApp orders, confirm by phone and record transfers.
    path === "/admin/orders" ||
    path.startsWith("/admin/orders/")
  );
}

/** Sidebar sections, in order. "top" has no heading (Today, notifications). */
export type NavGroup = "top" | "sales" | "money" | "stock" | "customers" | "shop";

export const NAV_GROUPS: ReadonlyArray<{ id: NavGroup; labelKey: string | null }> = [
  { id: "top", labelKey: null },
  { id: "sales", labelKey: "Admin.Shell.groupSales" },
  { id: "money", labelKey: "Admin.Nav.money" },
  { id: "stock", labelKey: "Admin.Shell.groupStock" },
  { id: "customers", labelKey: "Admin.Nav.customers" },
  { id: "shop", labelKey: "Admin.Shell.groupShop" },
];

export interface NavItem {
  href: string;
  labelKey: string;
  icon: LucideIcon;
  group: NavGroup;
  adminOnly?: true;
}

export const navItems: NavItem[] = [
  { href: "/admin", labelKey: "Admin.Nav.dashboard", icon: LayoutDashboard, group: "top", adminOnly: true },
  { href: "/admin/notifications", labelKey: "Admin.Nav.notifications", icon: Bell, group: "top" },
  { href: "/admin/counter", labelKey: "Admin.Nav.counter", icon: ScanLine, group: "sales" },
  { href: "/admin/orders", labelKey: "Admin.Nav.orders", icon: ShoppingCart, group: "sales" },
  { href: "/admin/reservations", labelKey: "Admin.Nav.reservations", icon: BookmarkCheck, group: "sales" },
  { href: "/admin/returns", labelKey: "Admin.Nav.returns", icon: RotateCcw, group: "sales" },
  { href: "/admin/courier-units", labelKey: "Admin.Nav.courierUnits", icon: Undo2, group: "sales" },
  { href: "/admin/gift-boxes", labelKey: "Admin.Nav.giftBoxes", icon: Gift, group: "sales" },
  { href: "/admin/money", labelKey: "Admin.Nav.money", icon: Landmark, group: "money", adminOnly: true },
  { href: "/admin/cash", labelKey: "Admin.Nav.cash", icon: Wallet, group: "money" },
  { href: "/admin/cash/courier", labelKey: "Admin.Nav.cashCourier", icon: Bike, group: "money" },
  { href: "/admin/counter/debts", labelKey: "Admin.Nav.counterDebts", icon: HandCoins, group: "money" },
  { href: "/admin/cash/history", labelKey: "Admin.Nav.cashHistory", icon: History, group: "money", adminOnly: true },
  { href: "/admin/margins", labelKey: "Admin.Nav.margins", icon: TrendingUp, group: "money", adminOnly: true },
  { href: "/admin/reports/losses", labelKey: "Admin.Nav.lossReport", icon: TrendingDown, group: "money", adminOnly: true },
  { href: "/admin/products", labelKey: "Admin.Nav.products", icon: Package, group: "stock", adminOnly: true },
  { href: "/admin/categories", labelKey: "Admin.Nav.categories", icon: FolderOpen, group: "stock", adminOnly: true },
  { href: "/admin/brands", labelKey: "Admin.Nav.brands", icon: Award, group: "stock", adminOnly: true },
  { href: "/admin/inventory", labelKey: "Admin.Nav.inventory", icon: Boxes, group: "stock" },
  { href: "/admin/receipts", labelKey: "Admin.Nav.receipts", icon: PackageCheck, group: "stock", adminOnly: true },
  { href: "/admin/stocktakes", labelKey: "Admin.Nav.stocktakes", icon: ClipboardCheck, group: "stock" },
  { href: "/admin/suppliers", labelKey: "Admin.Nav.suppliers", icon: Truck, group: "stock", adminOnly: true },
  { href: "/admin/users", labelKey: "Admin.Nav.customers", icon: Users, group: "customers", adminOnly: true },
  { href: "/admin/coupons", labelKey: "Admin.Nav.coupons", icon: Tag, group: "customers", adminOnly: true },
  { href: "/admin/comments", labelKey: "Admin.Nav.comments", icon: MessageSquare, group: "customers", adminOnly: true },
  { href: "/admin/banners", labelKey: "Admin.Nav.banners", icon: Image, group: "shop", adminOnly: true },
  { href: "/admin/pages", labelKey: "Admin.Nav.pages", icon: BookOpen, group: "shop", adminOnly: true },
  { href: "/admin/audit", labelKey: "Admin.Nav.audit", icon: FileText, group: "shop", adminOnly: true },
  { href: "/admin/plan", labelKey: "Admin.Nav.plan", icon: CreditCard, group: "shop", adminOnly: true },
  { href: "/admin/settings", labelKey: "Admin.Nav.settings", icon: Settings2, group: "shop", adminOnly: true },
];

/** The menu a role sees: the same rule the sidebar has always used (owner-only items hidden from others). */
export function visibleNavItems(userRole: string | null): NavItem[] {
  return navItems.filter((item) => !item.adminOnly || userRole === "admin");
}

/**
 * The menu item that owns a path: the longest href that is the path or a parent of it, so
 * "/admin/cash/courier" marks "Cash from couriers" and not "Cash" as well.
 */
export function activeNavHref(location: string, items: ReadonlyArray<NavItem> = navItems): string | null {
  let best: string | null = null;
  for (const { href } of items) {
    const match = href === "/admin"
      ? location === "/admin" || location === "/admin/"
      : location === href || location.startsWith(`${href}/`);
    if (match && (!best || href.length > best.length)) best = href;
  }
  return best;
}

/** Items grouped in sidebar order; empty groups are dropped. */
export function groupNavItems(items: ReadonlyArray<NavItem>) {
  return NAV_GROUPS.map((g) => ({ ...g, items: items.filter((i) => i.group === g.id) })).filter((g) => g.items.length > 0);
}
