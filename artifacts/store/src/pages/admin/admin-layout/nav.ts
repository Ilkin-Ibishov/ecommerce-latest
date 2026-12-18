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
