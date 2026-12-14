import {
  ScanLine, Camera, PackageCheck, Boxes, ShoppingCart, BookmarkCheck, ClipboardCheck, ListOrdered, RotateCcw,
  LayoutDashboard, Landmark, Wallet,
  type LucideIcon,
} from "lucide-react";
import { isStaffAllowedAdminPath } from "./nav";

/**
 * Quick actions for the phone "+" sheet and the command palette. Each one only opens a screen
 * that already exists; nothing here starts work by itself.
 */
export interface QuickAction {
  id: string;
  href: string;
  titleKey: string;
  subKey: string;
  icon: LucideIcon;
  /** Big tile on the "+" sheet (the rest are rows). */
  big?: true;
  adminOnly?: true;
}

export const quickActions: QuickAction[] = [
  { id: "sell", href: "/admin/counter", titleKey: "Admin.Shell.actSell", subKey: "Admin.Shell.actSellSub", icon: ScanLine, big: true },
  { id: "product", href: "/admin/products/new", titleKey: "Admin.Shell.actProduct", subKey: "Admin.Shell.actProductSub", icon: Camera, big: true, adminOnly: true },
  { id: "receive", href: "/admin/receipts", titleKey: "Admin.Shell.actReceive", subKey: "Admin.Shell.actReceiveSub", icon: PackageCheck, big: true, adminOnly: true },
  { id: "stock", href: "/admin/inventory", titleKey: "Admin.Shell.actStock", subKey: "Admin.Shell.actStockSub", icon: Boxes, big: true },
  { id: "order", href: "/admin/orders/new", titleKey: "Admin.Shell.actOrder", subKey: "Admin.Shell.actOrderSub", icon: ShoppingCart },
  { id: "reserve", href: "/admin/reservations", titleKey: "Admin.Shell.actReserve", subKey: "Admin.Shell.actReserveSub", icon: BookmarkCheck },
  { id: "return", href: "/admin/returns/new", titleKey: "Admin.Shell.actReturn", subKey: "Admin.Shell.actReturnSub", icon: RotateCcw },
  { id: "count", href: "/admin/stocktakes", titleKey: "Admin.Shell.actCount", subKey: "Admin.Shell.actCountSub", icon: ClipboardCheck },
  { id: "reorder", href: "/admin/inventory/reorder", titleKey: "Admin.Shell.actReorder", subKey: "Admin.Shell.actReorderSub", icon: ListOrdered, adminOnly: true },
];

/** Owners see every action; anyone else only actions whose screen their role may open. */
export function visibleQuickActions(userRole: string | null): QuickAction[] {
  if (userRole === "admin") return quickActions;
  return quickActions.filter((a) => !a.adminOnly && isStaffAllowedAdminPath(a.href));
}

export interface MobileTab {
  href: string;
  labelKey: string;
  icon: LucideIcon;
}

/**
 * The two tabs either side of "+" on the phone bar (the last slot is "More"). The owner starts the
 * day on Today and keeps Money close; a seller's day is the till and the cash box.
 */
export function mobileTabs(userRole: string | null): [MobileTab, MobileTab, MobileTab] {
  const orders: MobileTab = { href: "/admin/orders", labelKey: "Admin.Shell.tabOrders", icon: ShoppingCart };
  if (userRole === "admin") {
    return [
      { href: "/admin", labelKey: "Admin.Shell.tabToday", icon: LayoutDashboard },
      orders,
      { href: "/admin/money", labelKey: "Admin.Shell.tabMoney", icon: Landmark },
    ];
  }
  return [
    { href: "/admin/counter", labelKey: "Admin.Shell.tabCounter", icon: ScanLine },
    orders,
    { href: "/admin/cash", labelKey: "Admin.Shell.tabCash", icon: Wallet },
  ];
}
