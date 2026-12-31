import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PERMISSIONS, isPermission, type Permission } from "@workspace/common";
import { ROUTE_PERMISSIONS, permits as apiPermits } from "../../../api-server/src/lib/route-permissions";
import { NEEDS_YOU_PERMISSIONS as API_NEEDS_YOU } from "../../../api-server/src/lib/inbox";
import { expressionKeys, legacyAccess, permits } from "@/lib/admin-access";
import { MODULES, PAGE_GATES, PALETTE_EXTRAS, gateExpressions } from "@/pages/admin/admin-layout/modules";
import { quickActions } from "@/pages/admin/admin-layout/nav-actions";
import { NEEDS_YOU_PERMISSIONS } from "@/pages/admin/admin-layout/useNeedsYouCounts";
import { MANAGE_ORDER_STATUSES } from "@/pages/admin/order-detail/constants";
import { TEMPLATES, role } from "./helpers/rbac-templates";

/** #541 (rbac-v1.md §9.5): buttons, tabs and badges use the same keys as the API routes they call. */
const OWNER = legacyAccess("admin");

describe("#541 the UI uses the API's keys", () => {
  it("every module, tab, action, extra and page gate names real Permission keys", () => {
    const expressions = [...gateExpressions(), ...quickActions.flatMap((a) => (a.perm ? [a.perm] : []))];
    expect(expressions.length).toBeGreaterThan(40);
    for (const expression of expressions) {
      expect(() => expressionKeys(expression), expression).not.toThrow();
      expect(expressionKeys(expression).every(isPermission)).toBe(true);
    }
    const gated = [...MODULES.flatMap((m) => m.tabs), ...PALETTE_EXTRAS, ...PAGE_GATES];
    expect(gated.every((g) => g.perm !== undefined || g.owner === true || g.href === "/admin/notifications")).toBe(true);
  });

  it("each tab's key is the key of the list route it reads (Appendix A)", () => {
    const tabRoutes: Record<string, string> = {
      "/admin": "GET /admin/dashboard/summary",
      "/admin/counter/sales": "GET /admin/counter/sales",
      "/admin/orders": "GET /admin/orders/aged-holds",
      "/admin/reservations": "GET /admin/reservations",
      "/admin/returns": "GET /admin/returns",
      "/admin/courier-units": "GET /admin/courier-units",
      "/admin/products": "GET /admin/products",
      "/admin/brands": "GET /admin/brands",
      "/admin/categories": "POST /admin/categories",
      "/admin/gift-boxes": "GET /admin/gift-boxes",
      "/admin/receipts": "GET /admin/receipts",
      "/admin/stocktakes": "GET /admin/stocktakes",
      "/admin/inventory/reorder": "GET /admin/inventory/signals/reorder",
      "/admin/suppliers": "GET /admin/suppliers",
      "/admin/reports/losses": "GET /admin/reports/losses",
      "/admin/money": "GET /admin/money/summary",
      "/admin/money/profit": "GET /admin/money/summary",
      "/admin/cash": "GET /admin/cash/box",
      "/admin/money/receivable": "GET /admin/counter/debts",
      "/admin/coupons": "GET /admin/coupons",
      "/admin/comments": "GET /admin/comments",
      "/admin/banners": "GET /admin/banners",
      "/admin/pages": "GET /admin/pages",
    };
    const tabs = MODULES.flatMap((m) => m.tabs);
    for (const [href, route] of Object.entries(tabRoutes)) {
      expect(tabs.find((t) => t.href === href)?.perm, href).toBe(ROUTE_PERMISSIONS[route]);
    }
  });

  // Each row: a control, the route it calls, the expression the screen checks and the file that checks it.
  const BUTTONS: [string, string, string, string][] = [
    ["Receipt reverse", "POST /admin/receipts/:id/reverse", "stock.adjust", "pages/admin/ReceiptDetailPage.tsx"],
    ["New receipt", "POST /admin/receipts", "stock.manage", "pages/admin/ReceiptsPage.tsx"],
    ["New stocktake", "POST /admin/stocktakes", "stock.manage", "pages/admin/StocktakesPage.tsx"],
    ["Supplier add", "POST /admin/suppliers", "stock.manage", "pages/admin/SuppliersPage.tsx"],
    ["Product created from a receipt", "POST /admin/products", "products.manage", "pages/admin/ReceiptDetailPage.tsx"],
    ["Supplier add from a receipt", "POST /admin/suppliers", "stock.manage", "pages/admin/ReceiptDetailPage.tsx"],
    ["Supplier delete", "DELETE /admin/suppliers/:id", "stock.adjust", "pages/admin/SuppliersPage.tsx"],
    ["Quick stock set", "PATCH /admin/products/:id/stock", "stock.adjust", "pages/admin/InventoryPage.tsx"],
    ["Inventory hold", "POST /admin/reservations", "orders.manage|counter.manage", "pages/admin/InventoryPage.tsx"],
    ["Category delete", "DELETE /admin/categories/:id", "products.manage", "pages/admin/CategoriesPage.tsx"],
    ["Review delete", "DELETE /admin/comments/:id", "reviews.moderate+storefront.manage", "pages/admin/CommentsPage.tsx"],
    ["Courier units receive", "POST /admin/orders/:id/courier-units/receive", "orders.manage", "pages/admin/CourierUnitsPage.tsx"],
    ["Courier units not returned", "POST /admin/orders/:id/courier-units/not-returned", "money.manage", "pages/admin/CourierUnitsPage.tsx"],
    ["Courier units waive", "POST /admin/orders/:id/courier-units/waive", "money.out", "pages/admin/CourierUnitsPage.tsx"],
    ["Box batch plan", "POST /admin/gift-boxes/:id/batches", "stock.adjust", "pages/admin/GiftBoxPage.tsx"],
    ["Box edit", "PUT /admin/gift-boxes/:id", "products.manage", "pages/admin/GiftBoxPage.tsx"],
    ["Box new", "POST /admin/gift-boxes", "products.manage", "pages/admin/GiftBoxesPage.tsx"],
    ["Sale post pending", "POST /admin/counter/sales/:id/post-pending", "discounts.override", "pages/admin/CounterSalesPage.tsx"],
    ["Sale void", "POST /admin/counter/sales/:id/void", "refunds.approve", "pages/admin/CounterSalesPage.tsx"],
    ["Sale withdraw", "POST /admin/counter/sales/:id/withdraw", "counter.manage", "pages/admin/CounterSalesPage.tsx"],
    ["Debt repayment", "POST /admin/counter/customers/:id/repayments", "counter.manage", "pages/admin/CounterCustomerPage.tsx"],
    ["Debt write-off", "POST /admin/counter/customers/:id/write-offs", "money.out", "pages/admin/CounterCustomerPage.tsx"],
    ["Debt entry reverse", "POST /admin/counter/debt-entries/:id/reverse", "money.out", "pages/admin/CounterCustomerPage.tsx"],
    ["Debt limit", "PATCH /admin/counter/customers/:id/limit", "OWNER", "pages/admin/CounterCustomerPage.tsx"],
    ["Till sale", "POST /admin/counter/sales", "counter.manage", "pages/admin/CounterPage.tsx"],
    ["Cash start", "POST /admin/cash/start", "money.manage", "pages/admin/CashBoxPage.tsx"],
    ["Cash count", "POST /admin/cash/counts", "counter.manage", "pages/admin/CashBoxPage.tsx"],
    ["Cash expense", "POST /admin/expenses", "counter.manage|money.out", "pages/admin/CashBoxPage.tsx"],
    ["Money expense", "POST /admin/expenses", "counter.manage|money.out", "pages/admin/MoneyPage.tsx"],
    ["Courier hand-over", "POST /admin/courier-handovers", "counter.manage", "pages/admin/CourierHandoverPage.tsx"],
    ["Hand-over confirm", "POST /admin/courier-handovers/:id/confirm", "money.manage", "components/admin/cash/history/CourierHandoversTable.tsx"],
    ["Close approve", "POST /admin/cash/closes/:id/approve", "money.manage", "components/admin/cash/history/CashClosesTable.tsx"],
    ["Cash move reverse", "POST /admin/cash/movements/:id/reverse", "money.out", "components/admin/cash/history/CashMovementsTable.tsx"],
    ["Courier debt write-off", "POST /admin/couriers/:id/debt-write-offs", "money.out", "components/admin/cash/history/CourierDebtsTable.tsx"],
    ["Bank movement", "POST /admin/bank/movements", "money.manage", "components/admin/money/BankPanel.tsx"],
    ["Expense reverse", "POST /admin/expenses/:id/reverse", "money.out", "components/admin/money/ReverseButton.tsx"],
    ["Reservation release", "POST /admin/reservations/:id/release", "refunds.approve", "pages/admin/ReservationsPage.tsx"],
    ["Reservation payment", "POST /admin/reservations/:id/payment", "orders.manage|counter.manage", "pages/admin/ReservationsPage.tsx"],
    ["Return approve", "POST /admin/returns/:id/approve", "refunds.approve", "pages/admin/ReturnPage.tsx"],
    ["Orders reassign", "POST /admin/couriers/:id/reassign", "orders.manage", "pages/admin/OrdersPage.tsx"],
    ["Orders export", "GET /admin/orders/export", "OWNER", "pages/admin/OrdersPage.tsx"],
    ["Order status", "PATCH /admin/orders/:id/status", "orders.manage", "pages/admin/OrderDetailPage.tsx"],
    ["Order notes", "PATCH /admin/orders/:id/notes", "OWNER", "pages/admin/OrderDetailPage.tsx"],
    ["Order transfer void", "POST /admin/orders/:id/transfers/:transferId/void", "money.out", "pages/admin/OrderDetailPage.tsx"],
    ["Failed-order cancel", "POST /admin/orders/:id/failed-cancel", "orders.cancel", "pages/admin/order-detail/OrderAttemptsPanel.tsx"],
    ["Redeliver", "POST /admin/orders/:id/redeliver", "orders.manage", "pages/admin/order-detail/OrderAttemptsPanel.tsx"],
    ["Product delete", "DELETE /admin/products/:id", "products.manage", "pages/admin/ProductsPage.tsx"],
    ["Product save", "PATCH /admin/products/:id", "products.manage", "pages/admin/ProductFormPage.tsx"],
    ["Brand add", "POST /admin/brands", "products.manage", "pages/admin/BrandsPage.tsx"],
    ["Coupon add", "POST /admin/coupons", "coupons.manage", "pages/admin/CouponsPage.tsx"],
    ["Banner add", "POST /admin/banners", "storefront.manage", "pages/admin/BannersPage.tsx"],
    ["Page add", "POST /admin/pages", "storefront.manage", "pages/admin/PagesPage.tsx"],
  ];

  it.each(BUTTONS)("%s: the screen checks %s's key", (_name, route, expression, file) => {
    expect(ROUTE_PERMISSIONS[route], route).toBe(expression);
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const check = expression === "OWNER"
      ? /isOwner/
      : expression.includes("|") || expression.includes("+")
        ? new RegExp(`allows\\("${expression.replace(/[|+]/g, "\\$&")}"\\)`)
        : new RegExp(`can\\("${expression.replace(".", "\\.")}"\\)`);
    expect(source, file).toMatch(check);
  });

  it("the inbox map and the order statuses are the API's", () => {
    expect(NEEDS_YOU_PERMISSIONS).toEqual(API_NEEDS_YOU);
    const orders = readFileSync(new URL("../../../api-server/src/routes/admin/orders-status.ts", import.meta.url), "utf8");
    // #543: one list in @workspace/common; the status route must read it, not keep a copy of its own.
    expect(orders).toMatch(/new Set\(MANAGE_ORDER_STATUSES\)/);
    expect(orders).not.toMatch(/new Set\(\["phone_verified"/);
    expect(MANAGE_ORDER_STATUSES).toEqual([
      "phone_verified", "preparing", "ready_for_dispatch", "shipped", "delivered", "refused_at_delivery",
    ]);
  });

  it("permits() answers like the API registry's for every key set and expression", () => {
    const sets: Permission[][] = [[], ...Object.values(TEMPLATES), [...PERMISSIONS]];
    const expressions = [...new Set(Object.values(ROUTE_PERMISSIONS))];
    for (const keys of sets) {
      const access = role(keys);
      for (const expression of expressions) {
        expect(permits(access, expression), `${expression} for ${keys.join(",")}`)
          .toBe(apiPermits(expression, { owner: false, has: (p) => keys.includes(p) }));
        expect(permits(OWNER, expression)).toBe(true);
      }
    }
  });
});
