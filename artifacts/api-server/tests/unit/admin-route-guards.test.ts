import { describe, it, expect } from "vitest";
import type { IRouter } from "express";
import rootRouter from "../../src/routes/index";
import { ROUTE_PERMISSIONS, expressionKeys } from "../../src/lib/route-permissions";

/**
 * Route guards (S2), moved to permissions by #538 (docs/design-notes/rbac-v1.md §9.1, Appendix A, test T1).
 *
 * Walks every router the API mounts and reads the guard middleware on each route:
 * - `requireTeam` followed by `guard("METHOD /path")`, whose key must be the route's own key;
 * - `requireAdmin` alone, for owner-only routes (§4.4), whose registry entry must be "OWNER".
 * Every guarded route, and every route under /admin or /inventory, is a team route: it must have exactly one entry in
 * ROUTE_PERMISSIONS (lib/route-permissions.ts), and every entry must still have its route. A new route therefore fails
 * this test until its permission is decided. The pre-F2 role table (route-guard-table.ts) is kept for T2 only.
 */

type Walked = { key: string; names: string[]; own: string[]; ownGuardAt: number; guardKeys: string[] };

// `stack` is an internal Express field. Router-level middleware (router.use(fn)) applies to the routes after it.
type HandleLike = { routeKey?: unknown };
type LayerLike = {
  name?: string;
  route?: { path: unknown; methods?: Record<string, boolean>; stack?: Array<{ name?: string; handle?: HandleLike }> };
  handle?: { stack?: unknown };
};

function walk(router: IRouter, inherited: string[] = [], acc: Walked[] = []): Walked[] {
  const stack = (router as unknown as { stack?: LayerLike[] }).stack ?? [];
  const active = [...inherited];
  for (const layer of stack) {
    if (layer.route) {
      const own = layer.route.stack ?? [];
      const names = [...active, ...own.map((l) => String(l.name ?? ""))];
      const guardKeys = own.map((l) => l.handle?.routeKey).filter((k): k is string => typeof k === "string");
      const methods = layer.route.methods ?? {};
      for (const method of Object.keys(methods)) {
        if (methods[method] && method !== "_all") {
          acc.push({ key: `${method.toUpperCase()} ${String(layer.route.path)}`, names, own: own.map((l) => String(l.name ?? "")),
            ownGuardAt: own.findIndex((l) => typeof l.handle?.routeKey === "string"), guardKeys });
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

const TEAM_GUARDS = ["requireTeam", "requireAdmin", "requireStaffOrAdmin", "ownerOnly"];
const isTeamRoute = (r: Walked) =>
  r.names.some((n) => TEAM_GUARDS.includes(n)) || /^(GET|POST|PUT|PATCH|DELETE) \/(admin|inventory)\//.test(r.key);

// §6 (PR #307) and §4.1: money is money.view. These are the money routes that exist today.
const MONEY_ROUTES = [
  "GET /admin/dashboard/summary",
  "GET /admin/reports/margins",
  "GET /admin/margins",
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
const team = walked.filter(isTeamRoute);
const byKey = new Map(team.map((r) => [r.key, r]));

describe("route permissions match the registry (#538 T1)", () => {
  it("gives every team route one registry entry", () => {
    expect(team.filter((r) => ROUTE_PERMISSIONS[r.key] === undefined).map((r) => r.key)).toEqual([]);
  });

  it("has no registry entry for a route that is gone", () => {
    expect(Object.keys(ROUTE_PERMISSIONS).filter((key) => !byKey.has(key))).toEqual([]);
  });

  it("declares each team route once", () => {
    const keys = team.map((r) => r.key);
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });

  it("guards each team route with requireTeam and guard(own key), or requireAdmin on an OWNER route", () => {
    const wrong = team.flatMap((r) => {
      const expression = ROUTE_PERMISSIONS[r.key];
      if (r.names.includes("requireStaffOrAdmin") || r.names.includes("ownerOnly")) return [`${r.key}: old role guard`];
      if (r.names.includes("requireTeam")) {
        const teamAt = r.own.indexOf("requireTeam");
        const guardAt = r.ownGuardAt;
        if (r.guardKeys.length !== 1 || r.guardKeys[0] !== r.key) return [`${r.key}: guard(${r.guardKeys.join(", ")})`];
        return guardAt > teamAt ? [] : [`${r.key}: guard before requireTeam`];
      }
      if (r.names.includes("requireAdmin")) return expression === "OWNER" ? [] : [`${r.key}: requireAdmin on ${expression}`];
      return [`${r.key}: no guard`];
    });
    expect(wrong).toEqual([]);
  });

  it("names only catalog keys in every expression", () => {
    const bad = Object.entries(ROUTE_PERMISSIONS).flatMap(([key, expression]) => {
      try {
        expressionKeys(expression);
        return [];
      } catch (err) {
        return [`${key}: ${(err as Error).message}`];
      }
    });
    expect(bad).toEqual([]);
  });

  it("keeps the money routes on money.view", () => {
    expect(MONEY_ROUTES.map((key) => `${key}: ${ROUTE_PERMISSIONS[key] ?? "missing"}`)).toEqual(
      MONEY_ROUTES.map((key) => `${key}: money.view`),
    );
  });

  it("lists the runtime-built assembly-batch paths explicitly (§18.3)", () => {
    expect(byKey.has("POST /admin/assembly-batches/:id/close")).toBe(true);
    expect(byKey.has("POST /admin/assembly-batches/:id/cancel")).toBe(true);
  });

  it("finds the routers it walks", () => {
    expect(team.length).toBe(Object.keys(ROUTE_PERMISSIONS).length);
    expect(team.length).toBeGreaterThan(229);
  });
});
