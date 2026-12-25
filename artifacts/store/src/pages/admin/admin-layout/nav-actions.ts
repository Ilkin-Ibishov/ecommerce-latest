import {
  ScanLine, Camera, PackageCheck, Boxes, ShoppingCart, BookmarkCheck, ClipboardCheck, ListOrdered, RotateCcw,
  type LucideIcon,
} from "lucide-react";
import { hasPermission, isOwner, type AdminAccess } from "@/lib/admin-access";
import { NEW_RECEIPT_HREF, canOpen, canSee, moduleHref, visibleModules, type ModuleKey, type NavGate } from "./modules";

/**
 * Quick actions for the phone "+" sheet and the command palette. Each one only opens a screen
 * that already exists; nothing here starts work by itself.
 */
export interface QuickAction extends NavGate {
  id: string;
  href: string;
  titleKey: string;
  subKey: string;
  icon: LucideIcon;
  /** Big tile on the "+" sheet (the rest are rows). */
  big?: true;
}

export const quickActions: QuickAction[] = [
  { id: "sell", href: "/admin/counter", titleKey: "Admin.Shell.actSell", subKey: "Admin.Shell.actSellSub", icon: ScanLine, big: true, perm: "counter.manage" },
  { id: "product", href: "/admin/products/new", titleKey: "Admin.Shell.actProduct", subKey: "Admin.Shell.actProductSub", icon: Camera, big: true, perm: "products.manage" },
  { id: "receive", href: NEW_RECEIPT_HREF, titleKey: "Admin.Shell.actReceive", subKey: "Admin.Shell.actReceiveSub", icon: PackageCheck, big: true, perm: "stock.manage" },
  { id: "stock", href: "/admin/inventory", titleKey: "Admin.Shell.actStock", subKey: "Admin.Shell.actStockSub", icon: Boxes, big: true, perm: "stock.manage" },
  { id: "order", href: "/admin/orders/new", titleKey: "Admin.OrderDesk.newOrder", subKey: "Admin.Shell.actOrderSub", icon: ShoppingCart, perm: "orders.manage" },
  { id: "reserve", href: "/admin/reservations", titleKey: "Admin.Shell.actReserve", subKey: "Admin.Shell.actReserveSub", icon: BookmarkCheck, perm: "orders.manage|counter.manage" },
  { id: "return", href: "/admin/returns/new", titleKey: "Admin.Shell.actReturn", subKey: "Admin.Shell.actReturnSub", icon: RotateCcw, perm: "orders.manage|counter.manage" },
  { id: "count", href: "/admin/stocktakes", titleKey: "Admin.Shell.actCount", subKey: "Admin.Shell.actCountSub", icon: ClipboardCheck, perm: "stock.manage" },
  { id: "reorder", href: "/admin/inventory/reorder", titleKey: "Admin.Shell.actReorder", subKey: "Admin.Shell.actReorderSub", icon: ListOrdered, perm: "stock.adjust" },
];

/** #541: an action shows when its own key allows it and its screen may open (same keys as the routes). */
export function visibleQuickActions(access: AdminAccess): QuickAction[] {
  return quickActions.filter((a) => canSee(access, a) && canOpen(access, a.href));
}

export interface MobileTab {
  moduleKey: ModuleKey;
  href: string;
  labelKey: string;
  icon: LucideIcon;
}

/** An employee's bar, in order of preference; the first three modules they see fill it (#541). */
const TEAM_BAR_ORDER: readonly ModuleKey[] = ["till", "orders", "money", "today", "stock", "products", "customers", "storefront", "team"];

/**
 * The module keys on the phone bar either side of "+" (the last slot is "More"). The owner starts the
 * day on Today and keeps Money close; a seller's day is the till and the cash box; any other role gets its
 * first visible modules.
 */
export function mobileTabKeys(access: AdminAccess): ModuleKey[] {
  if (isOwner(access)) return ["today", "orders", "money"];
  const visible = new Set(visibleModules(access).map((m) => m.key));
  return TEAM_BAR_ORDER.filter((key) => visible.has(key)).slice(0, 3);
}

/** The bar's tabs, read from the module map; Money without money.view (the cash box only) keeps its "Cash" label. */
export function mobileTabs(access: AdminAccess): MobileTab[] {
  const modules = visibleModules(access);
  return mobileTabKeys(access).flatMap((key) => {
    const module = modules.find((m) => m.key === key);
    if (!module) return [];
    const labelKey = key === "money" && !hasPermission(access, "money.view") ? "Admin.Shell.tabCash" : module.labelKey;
    return [{ moduleKey: key, href: moduleHref(module), labelKey, icon: module.icon }];
  });
}
