import { describe, it, expect } from "vitest";
import type { IRouter } from "express";
import adminRouter from "../src/routes/admin/index";

/**
 * Admin route-registration parity test (Task 10.2 / R9.4, design §13).
 *
 * The admin API was split from a single `routes/admin.ts` into per-domain
 * modules under `routes/admin/` aggregated by `routes/admin/index.ts`
 * (task 10.1). This test guards the split by introspecting the aggregated
 * router's layer stack — it does NOT start a server or touch the database.
 *
 * It asserts two things:
 *   1. The exact SET of admin routes (method + path) is registered — nothing
 *      added, nothing dropped by the split.
 *   2. Ordering-sensitive routes keep their relative registration order, so a
 *      more specific literal route is never shadowed by a `:id` param route
 *      that should follow it.
 */

type RegisteredRoute = { method: string; path: string };

/**
 * Recursively flatten an Express router's layer stack into an ordered list of
 * { method, path } in registration order. Mounted sub-routers (added via
 * `router.use(subRouter)`) are walked depth-first; because every admin route
 * is declared with an absolute path (e.g. "/admin/products/:id"), the path on
 * each route layer is already the full path.
 */
function flattenRoutes(router: IRouter, acc: RegisteredRoute[] = []): RegisteredRoute[] {
  // `stack` is an internal Express field not present on the public type.
  const stack: any[] = (router as any).stack ?? [];
  for (const layer of stack) {
    if (layer.route) {
      const path: string = layer.route.path;
      const methods: Record<string, boolean> = layer.route.methods ?? {};
      for (const method of Object.keys(methods)) {
        if (methods[method] && method !== "_all") {
          acc.push({ method: method.toUpperCase(), path });
        }
      }
    } else if (layer.handle && (layer.handle as any).stack) {
      flattenRoutes(layer.handle as IRouter, acc);
    }
  }
  return acc;
}

const routes = flattenRoutes(adminRouter);
const keys = routes.map((r) => `${r.method} ${r.path}`);

/** Index of the first route matching method + path (or -1). */
function indexOf(method: string, path: string): number {
  return keys.indexOf(`${method} ${path}`);
}

// The complete inventory of admin endpoints the split must preserve (R9.4).
const EXPECTED_ROUTES = [
  // usage.ts
  "GET /admin/usage",
  // trial.ts
  "GET /admin/trial",
  // plan.ts (S15)
  "GET /admin/plan",
  "POST /admin/plan/choose",
  "POST /admin/plan/invoices/:id/paid",
  // domain.ts (S15)
  "GET /admin/domain",
  "POST /admin/domain",
  "POST /admin/domain/check",
  "DELETE /admin/domain",
  // onboarding.ts (S15)
  "GET /admin/onboarding",
  // products.ts
  "POST /admin/upload",
  "GET /admin/products",
  "POST /admin/products",
  "POST /admin/products/import",
  "PATCH /admin/products/bulk-flag",
  "DELETE /admin/products/bulk",
  "PATCH /admin/products/:id",
  "DELETE /admin/products/:id",
  "PATCH /admin/products/:id/price",
  "PATCH /admin/products/:id/stock",
  "POST /admin/products/:id/duplicate",
  // banners.ts
  "GET /admin/banners",
  "POST /admin/banners",
  "PATCH /admin/banners/:id",
  "DELETE /admin/banners/:id",
  // brands-management.ts
  "GET /admin/brands",
  "POST /admin/brands",
  "PATCH /admin/brands/reorder",
  "PATCH /admin/brands/:id",
  "DELETE /admin/brands/:id",
  // manual-orders.ts (S9)
  "POST /admin/orders/manual",
  // orders.ts
  "GET /admin/orders/export",
  "GET /admin/orders/aged-holds",
  "PATCH /admin/orders/:id/status",
  "PATCH /admin/orders/:id/notes",
  "GET /admin/orders/:id/notifications",
  // order-edit.ts (S9)
  "PATCH /admin/orders/:id",
  // order-calls-transfers.ts (S9)
  "POST /admin/orders/:id/calls",
  "POST /admin/orders/:id/transfers",
  "POST /admin/orders/:id/transfers/:transferId/void",
  // courier-units.ts (S4)
  "GET /admin/courier-units",
  "POST /admin/orders/:id/courier-units/receive",
  "POST /admin/orders/:id/courier-units/not-returned",
  "POST /admin/orders/:id/courier-units/waive",
  "GET /admin/delivery-methods",
  "POST /admin/delivery-methods",
  "POST /admin/delivery-methods/preset",
  "PATCH /admin/delivery-methods/:id",
  "DELETE /admin/delivery-methods/:id",
  "GET /admin/couriers",
  "POST /admin/orders/:id/courier",
  // categories.ts
  "POST /admin/categories",
  "PUT /admin/categories/reorder",
  "PATCH /admin/categories/:id",
  "DELETE /admin/categories/:id",
  // coupons.ts
  "GET /admin/coupons",
  "POST /admin/coupons",
  "PATCH /admin/coupons/:id",
  "DELETE /admin/coupons/:id",
  // whatsapp.ts
  "GET /admin/whatsapp/status",
  "POST /admin/whatsapp/test",
  "POST /admin/notifications/:id/retry",
  // whatsapp-settings.ts
  "GET /admin/settings/whatsapp",
  "PUT /admin/settings/whatsapp",
  "DELETE /admin/settings/whatsapp",
  "POST /admin/settings/whatsapp/test",
  // users.ts
  "GET /admin/users",
  "POST /admin/users",
  "PATCH /admin/users/:id/role",
  // user-passwords.ts
  "POST /admin/users/:id/reset-password",
  // settings.ts
  "GET /admin/settings",
  "PATCH /admin/settings",
  // comments.ts
  "GET /admin/comments",
  "PATCH /admin/comments/:id",
  "DELETE /admin/comments/:id",
  // suppliers.ts
  "GET /admin/suppliers",
  "GET /admin/suppliers/:id",
  "POST /admin/suppliers",
  "PATCH /admin/suppliers/:id",
  "DELETE /admin/suppliers/:id",
  // receipts.ts
  "GET /admin/receipts",
  "POST /admin/receipts",
  "GET /admin/receipts/:id",
  "PATCH /admin/receipts/:id",
  "DELETE /admin/receipts/:id",
  "POST /admin/receipts/:id/post",
  "POST /admin/receipts/:id/reverse",
  // receipt-lines.ts
  "POST /admin/receipts/:id/lines",
  "PATCH /admin/receipts/:id/lines/:lineId",
  "DELETE /admin/receipts/:id/lines/:lineId",
  // margins.ts
  "GET /admin/reports/margins,/admin/margins",
  // loss-report.ts (S4)
  "GET /admin/reports/losses",
  // stocktakes.ts
  "GET /admin/stocktakes",
  "POST /admin/stocktakes",
  "GET /admin/stocktakes/:id",
  "PATCH /admin/stocktakes/:id",
  "DELETE /admin/stocktakes/:id",
  "GET /admin/stocktakes/:id/variance",
  "POST /admin/stocktakes/:id/resolve",
  "POST /admin/stocktakes/:id/opening-costs",
  "POST /admin/stocktakes/:id/post",
  "GET /admin/stocktakes/:id/uncounted",
  // stocktake-lines.ts
  "POST /admin/stocktakes/:id/lines",
  "PATCH /admin/stocktakes/:id/lines/:lineId",
  "DELETE /admin/stocktakes/:id/lines/:lineId",
  // reservations.ts
  "GET /admin/reservations",
  "GET /admin/reservations/aged",
  "POST /admin/reservations",
  "POST /admin/reservations/:id/payment",
  "POST /admin/reservations/:id/fulfil",
  "POST /admin/reservations/:id/release",
  "PATCH /admin/reservations/:id/price",
  // counter-lookup.ts (M3a)
  "GET /admin/counter/lookup",
  "GET /admin/counter/bundles",
  // counter-sales.ts (M3a)
  "POST /admin/counter/sales",
  "GET /admin/counter/sales",
  "GET /admin/counter/sales/:id",
  "POST /admin/counter/sales/:id/void",
  "POST /admin/counter/sales/:id/withdraw",
  "POST /admin/counter/sales/:id/post-pending",
  "GET /admin/counter/flagged",
  "GET /admin/counter/customers",
  "POST /admin/counter/customers",
  "GET /admin/counter/customers/:id",
  "PATCH /admin/counter/customers/:id/limit",
  "POST /admin/counter/customers/:id/repayments",
  "POST /admin/counter/customers/:id/write-offs",
  "POST /admin/counter/debt-entries/:id/reverse",
  "GET /admin/counter/debts",
  "GET /admin/counter/settings",
  "PUT /admin/counter/settings",
  // bundles.ts (M3a)
  "GET /admin/bundles",
  "POST /admin/bundles",
  "PUT /admin/bundles/:id",
  "DELETE /admin/bundles/:id",
  // gift-boxes.ts, gift-box-batches.ts (S13)
  "GET /admin/gift-boxes",
  "POST /admin/gift-boxes",
  "GET /admin/gift-boxes/:id",
  "PUT /admin/gift-boxes/:id",
  "POST /admin/gift-boxes/:id/batches",
  "POST /admin/assembly-batches/:id/confirm",
  "POST /admin/assembly-batches/:id/damage",
  "POST /admin/assembly-batches/:id/close",
  "POST /admin/assembly-batches/:id/cancel",
  "POST /admin/gift-boxes/:id/break",
  // returns.ts (S11)
  "GET /admin/returns/source",
  "POST /admin/returns/preview",
  "POST /admin/returns",
  "GET /admin/returns",
  "GET /admin/returns/:id",
  "POST /admin/returns/:id/exchange",
  "POST /admin/returns/:id/approve",
  "POST /admin/returns/:id/reject",
  // inventory-signals.ts (M4)
  "GET /admin/inventory/signals/summary",
  "GET /admin/inventory/signals/low-stock",
  "GET /admin/inventory/signals/dead-stock",
  "GET /admin/inventory/signals/reorder",
  "GET /admin/inventory/availability",
  // inbox.ts (M4b)
  "GET /admin/inbox/count",
  "GET /admin/inbox",
  "POST /admin/inbox/seen",
  // dashboard.ts (SHL-005, SHL-006)
  "GET /admin/dashboard/summary",
  // S7 cash box, movements and courier hand-overs.
  "GET /admin/cash/box",
  "GET /admin/cash/people",
  "POST /admin/cash/start",
  "POST /admin/cash/counts",
  "POST /admin/cash/closes",
  "GET /admin/cash/closes",
  "POST /admin/cash/closes/:id/approve",
  "GET /admin/cash/movements",
  "POST /admin/cash/movements",
  "POST /admin/cash/movements/:id/reverse",
  "GET /admin/couriers/cash",
  "GET /admin/couriers/:id/orders-to-settle",
  "POST /admin/couriers/:id/debt-write-offs",
  "GET /admin/courier-handovers",
  "POST /admin/courier-handovers",
  "POST /admin/courier-handovers/:id/confirm",
  "POST /admin/courier-handovers/:id/reopen",
  // S8 money page: expenses, bank and profit.
  "GET /admin/money/summary",
  "GET /admin/money/activity",
  "POST /admin/expenses",
  "POST /admin/expenses/:id/reverse",
  "GET /admin/bank",
  "POST /admin/bank/start",
  "PUT /admin/bank/settings",
  "POST /admin/bank/payouts",
  "POST /admin/bank/payouts/:id/reverse",
  "POST /admin/bank/movements",
  "POST /admin/bank/movements/:id/reverse",
  "POST /admin/bank/checks",
  // barcodes.ts (#411)
  "GET /admin/barcodes/lookup",
  "POST /admin/barcodes/generate",
  "POST /admin/variants/:id/barcode/generate",
  "POST /admin/barcodes/labels",
] as const;

describe("admin router registration parity (R9.4, design §13)", () => {
  it("registers every expected admin route exactly once (method + path set parity)", () => {
    // Set parity: same membership, no missing routes, no extras, no dupes.
    expect([...keys].sort()).toEqual([...EXPECTED_ROUTES].sort());
    // No duplicate (method, path) registrations leaked in from the split.
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("preserves the full registration order of the aggregated admin router", () => {
    // Locks the complete relative order as a regression guard. This inherently
    // covers every ordering-sensitive case asserted individually below.
    expect(keys).toEqual([...EXPECTED_ROUTES]);
  });

  it("keeps /admin/orders/export and /admin/orders/aged-holds ahead of every /admin/orders/:id route", () => {
    const exportIdx = indexOf("GET", "/admin/orders/export");
    const agedHoldsIdx = indexOf("GET", "/admin/orders/aged-holds");
    expect(exportIdx).toBeGreaterThanOrEqual(0);
    expect(agedHoldsIdx).toBeGreaterThanOrEqual(0);

    const orderIdRoutes = keys
      .map((k, i) => ({ k, i }))
      .filter(({ k }) => k.includes(" /admin/orders/:id"));
    expect(orderIdRoutes.length).toBeGreaterThan(0);
    for (const { k, i } of orderIdRoutes) {
      expect(exportIdx, `export must precede ${k}`).toBeLessThan(i);
      expect(agedHoldsIdx, `aged-holds must precede ${k}`).toBeLessThan(i);
    }
  });

  it("keeps the literal bulk product routes ahead of ALL /admin/products/:id routes (shadowing fix)", () => {
    // The literal "bulk-flag" / "bulk" paths MUST be registered before every
    // `/admin/products/:id*` param route, otherwise Express's `:id` matches
    // "bulk-flag"/"bulk" as an id and shadows the bulk handlers (the pre-existing
    // bug fixed in the architecture-refactoring follow-up). This asserts the
    // corrected order: bulk routes precede the two-segment PATCH/DELETE /:id
    // routes AND the multi-segment /:id/stock, /:id/duplicate routes.
    const bulkFlag = indexOf("PATCH", "/admin/products/bulk-flag");
    const bulkDelete = indexOf("DELETE", "/admin/products/bulk");

    const idRoutes = keys
      .map((k, i) => ({ k, i }))
      .filter(({ k }) => /\s\/admin\/products\/:id/.test(k));

    expect(bulkFlag).toBeGreaterThanOrEqual(0);
    expect(bulkDelete).toBeGreaterThanOrEqual(0);
    expect(idRoutes.length).toBeGreaterThan(0);

    for (const { k, i } of idRoutes) {
      expect(bulkFlag, `bulk-flag must precede ${k}`).toBeLessThan(i);
      expect(bulkDelete, `bulk must precede ${k}`).toBeLessThan(i);
    }
  });
});
