import { describe, it, expect } from "vitest";
import type { IRouter } from "express";
import rootRouter from "../../src/routes/index";
import { ROUTE_GUARDS } from "./route-guard-table";

/**
 * S2 route guards (docs/tasks/s2-roles.md, criteria 5, 6 and 11).
 *
 * Walks every router the API mounts and reads the guard middleware on each route by its function name:
 * - requireAdmin, or requireStaffOrAdmin followed by ownerOnly: "owner" (the store owner only);
 * - requireStaffOrAdmin alone: "seller" (the owner and sellers).
 * Neither guard lets a courier or a customer through, so every route in the table answers 403 to a courier.
 * Each guarded route, and each route under /admin or /inventory, must have a row here with the same guard,
 * and every row must still exist. A new route therefore fails this test until its guard is decided against
 * docs/design-notes/roles-and-permissions.md §2.
 */

type Guard = "owner" | "seller" | "none";
type Walked = { key: string; guard: Guard };

const OWNER_GUARD = "requireAdmin";
const STAFF_GUARD = "requireStaffOrAdmin";
const OWNER_ONLY = "ownerOnly";

function guardOf(names: string[]): Guard {
  if (names.includes(OWNER_GUARD)) return "owner";
  if (names.includes(STAFF_GUARD)) return names.includes(OWNER_ONLY) ? "owner" : "seller";
  return "none";
}

// `stack` is an internal Express field. Router-level middleware (router.use(fn)) applies to the routes after it.
type LayerLike = {
  name?: string;
  route?: { path: unknown; methods?: Record<string, boolean>; stack?: Array<{ name?: string }> };
  handle?: { stack?: unknown };
};

function walk(router: IRouter, inherited: string[] = [], acc: Walked[] = []): Walked[] {
  const stack = (router as unknown as { stack?: LayerLike[] }).stack ?? [];
  const active = [...inherited];
  for (const layer of stack) {
    if (layer.route) {
      const names = [...active, ...(layer.route.stack ?? []).map((l) => String(l.name ?? ""))];
      const methods = layer.route.methods ?? {};
      for (const method of Object.keys(methods)) {
        if (methods[method] && method !== "_all") {
          acc.push({ key: `${method.toUpperCase()} ${String(layer.route.path)}`, guard: guardOf(names) });
        }
      }
    } else if (layer.handle && Array.isArray(layer.handle.stack)) {
      walk(layer.handle as unknown as IRouter, active, acc);
    } else if (layer.name) {
      active.push(layer.name);
    }
  }
  return acc;
}

// §6 (PR #307): only the owner sees money. These are the money routes that exist today.
const MONEY_ROUTES = [
  "GET /admin/dashboard/summary",
  "GET /admin/reports/margins,/admin/margins",
  "GET /admin/counter/flagged",
  "GET /admin/reports/losses",
  "GET /admin/cash/closes",
  "GET /admin/cash/movements",
  "GET /admin/courier-handovers",
  "GET /admin/money/summary",
  "GET /admin/money/activity",
  "GET /admin/bank",
];

const walked = walk(rootRouter);
const byKey = new Map(walked.map((r) => [r.key, r.guard]));

describe("route guards match the roles table (S2)", () => {
  it("gives every guarded or admin route a row with the same guard", () => {
    const wrong = walked
      .filter((r) => r.guard !== "none" || /^(GET|POST|PUT|PATCH|DELETE) \/(admin|inventory)\//.test(r.key))
      .filter((r) => ROUTE_GUARDS[r.key] !== r.guard)
      .map((r) => `${r.key}: route has ${r.guard}, table has ${ROUTE_GUARDS[r.key] ?? "no row"}`);
    expect(wrong).toEqual([]);
  });

  it("has no row for a route that is gone", () => {
    expect(Object.keys(ROUTE_GUARDS).filter((key) => !byKey.has(key))).toEqual([]);
  });

  it("keeps the money routes owner only", () => {
    expect(MONEY_ROUTES.map((key) => `${key}: ${byKey.get(key) ?? "missing"}`)).toEqual(
      MONEY_ROUTES.map((key) => `${key}: owner`),
    );
  });

  it("finds the routers it walks", () => {
    expect(walked.length).toBeGreaterThan(Object.keys(ROUTE_GUARDS).length);
  });
});
