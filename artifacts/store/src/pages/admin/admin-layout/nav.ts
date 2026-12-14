import {
  LayoutDashboard, Package, Boxes, BookmarkCheck, ClipboardCheck, ShoppingCart, Users, Tag, FolderOpen,
  MessageSquare, FileText, Image, Settings2,
  BookOpen, Award, ScanLine, Gift, Bell, Truck, PackageCheck, TrendingUp, TrendingDown, Undo2, CreditCard, HandCoins,
  Wallet, Bike, History, RotateCcw, Landmark,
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
    // S11: sellers record returns; the owner approves them.
    path === "/admin/returns" ||
    path.startsWith("/admin/returns/") ||
    path.startsWith("/admin/notifications") ||
    // S9: sellers take phone and WhatsApp orders, confirm by phone and record transfers.
    path === "/admin/orders" ||
    path.startsWith("/admin/orders/")
  );
}

export const navItems = [
  { href: "/admin", labelKey: "Admin.Nav.dashboard", icon: LayoutDashboard, adminOnly: true },
  { href: "/admin/notifications", labelKey: "Admin.Nav.notifications", icon: Bell },
  { href: "/admin/products", labelKey: "Admin.Nav.products", icon: Package, adminOnly: true },
  { href: "/admin/inventory", labelKey: "Admin.Nav.inventory", icon: Boxes },
  { href: "/admin/counter", labelKey: "Admin.Nav.counter", icon: ScanLine },
  { href: "/admin/counter/debts", labelKey: "Admin.Nav.counterDebts", icon: HandCoins },
  { href: "/admin/cash", labelKey: "Admin.Nav.cash", icon: Wallet },
  { href: "/admin/cash/courier", labelKey: "Admin.Nav.cashCourier", icon: Bike },
  { href: "/admin/cash/history", labelKey: "Admin.Nav.cashHistory", icon: History, adminOnly: true },
  { href: "/admin/money", labelKey: "Admin.Nav.money", icon: Landmark, adminOnly: true },
  { href: "/admin/reservations", labelKey: "Admin.Nav.reservations", icon: BookmarkCheck },
  { href: "/admin/courier-units", labelKey: "Admin.Nav.courierUnits", icon: Undo2 },
  { href: "/admin/gift-boxes", labelKey: "Admin.Nav.giftBoxes", icon: Gift },
  { href: "/admin/returns", labelKey: "Admin.Nav.returns", icon: RotateCcw },
  { href: "/admin/stocktakes", labelKey: "Admin.Nav.stocktakes", icon: ClipboardCheck },
  { href: "/admin/receipts", labelKey: "Admin.Nav.receipts", icon: PackageCheck, adminOnly: true },
  { href: "/admin/suppliers", labelKey: "Admin.Nav.suppliers", icon: Truck, adminOnly: true },
  { href: "/admin/margins", labelKey: "Admin.Nav.margins", icon: TrendingUp, adminOnly: true },
  { href: "/admin/reports/losses", labelKey: "Admin.Nav.lossReport", icon: TrendingDown, adminOnly: true },
  { href: "/admin/orders", labelKey: "Admin.Nav.orders", icon: ShoppingCart },
  { href: "/admin/users", labelKey: "Admin.Nav.customers", icon: Users, adminOnly: true },
  { href: "/admin/coupons", labelKey: "Admin.Nav.coupons", icon: Tag, adminOnly: true },
  { href: "/admin/banners", labelKey: "Admin.Nav.banners", icon: Image, adminOnly: true },
  { href: "/admin/brands", labelKey: "Admin.Nav.brands", icon: Award, adminOnly: true },
  { href: "/admin/categories", labelKey: "Admin.Nav.categories", icon: FolderOpen, adminOnly: true },
  { href: "/admin/comments", labelKey: "Admin.Nav.comments", icon: MessageSquare, adminOnly: true },
  { href: "/admin/audit", labelKey: "Admin.Nav.audit", icon: FileText, adminOnly: true },
  { href: "/admin/pages", labelKey: "Admin.Nav.pages", icon: BookOpen, adminOnly: true },
  { href: "/admin/plan", labelKey: "Admin.Nav.plan", icon: CreditCard, adminOnly: true },
  { href: "/admin/settings", labelKey: "Admin.Nav.settings", icon: Settings2, adminOnly: true },
];
