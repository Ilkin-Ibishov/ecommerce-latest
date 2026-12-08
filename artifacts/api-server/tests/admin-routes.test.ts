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
 * It asserts the exact SET of admin routes (method + path) — nothing added,
 * nothing dropped by the split. Registration ORDER is deliberately not pinned
 * here: shadowing of literal paths by `:id` routes is covered by the
 * request-level `admin-routing.test.ts` (audit L5, #183).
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

// The complete inventory of admin endpoints the split must preserve (R9.4).
const EXPECTED_ROUTES = [
  // usage.ts
  "GET /admin/usage",
  // trial.ts
  "GET /admin/trial",
  // products.ts
  "POST /admin/upload",
  "GET /admin/products",
  "POST /admin/products",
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
  // orders.ts
  "GET /admin/orders/export",
  "PATCH /admin/orders/:id/status",
  "PATCH /admin/orders/:id/notes",
  "GET /admin/orders/:id/notifications",
  // categories.ts
  "POST /admin/categories",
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
  // settings.ts
  "GET /admin/settings",
  "PATCH /admin/settings",
  // comments.ts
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
  "POST /admin/counter/sales/:id/post-pending",
  "GET /admin/counter/flagged",
  // bundles.ts (M3a)
  "GET /admin/bundles",
  "POST /admin/bundles",
  "PUT /admin/bundles/:id",
  "DELETE /admin/bundles/:id",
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
] as const;

describe("admin router registration parity (R9.4, design §13)", () => {
  it("registers every expected admin route exactly once (method + path set parity)", () => {
    // Set parity: same membership, no missing routes, no extras, no dupes.
    expect([...keys].sort()).toEqual([...EXPECTED_ROUTES].sort());
    // No duplicate (method, path) registrations leaked in from the split.
    expect(new Set(keys).size).toBe(keys.length);
  });
});
