import type { Request, Response, NextFunction } from "express";
import type { Permission } from "@workspace/common";

/**
 * #538: unit-test helpers for routes that moved from requireAdmin / requireStaffOrAdmin to requireTeam + guard().
 * A pre-F2 "staff" member is a Seller (rbac-v1.md §5.1, §5.2): the same seven keys.
 */
export const SELLER_KEYS: readonly Permission[] = [
  "stock.view", "stock.manage", "counter.view", "counter.manage", "orders.view", "orders.manage", "reviews.moderate",
];

type Middleware = (req: Request, res: Response, next: NextFunction) => unknown;

/**
 * The module mock for src/middlewares/requireTeam: the real can/guard/requirePermission, and a requireTeam that runs
 * the test's own mocked session middleware (its old requireStaffOrAdmin or requireAdmin mock). When that one sets no
 * role the caller is the owner; a "staff" caller gets the Seller keys unless the test set req.permissions itself.
 *   vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
 *     .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
 */
export function teamMock<T extends object>(actual: T, session: Middleware): T & { requireTeam: Middleware } {
  const requireTeam: Middleware = (req, res, next) =>
    session(req, res, (err?: unknown) => {
      if (err) return next(err);
      if (req.userRole === undefined) req.userRole = "admin";
      if (req.userRole === "staff" && req.permissions === undefined) req.permissions = new Set(SELLER_KEYS);
      next();
    });
  Object.defineProperty(requireTeam, "name", { value: "requireTeam" });
  return { ...actual, requireTeam };
}

/** A fake get_team_access answer for tests that run the real requireTeam against a mocked Supabase client. */
export function teamAccess(role: string | null, permissions?: readonly Permission[]) {
  if (role === null) return { data: null, error: null };
  const keys = permissions ?? (role === "staff" ? SELLER_KEYS : []);
  return {
    data: { role, store_role_id: role === "staff" ? "role-seller" : null, store_role_name: role === "staff" ? "Satıcı" : null, permissions: [...keys] },
    error: null,
  };
}

/** `rpc` for a fake admin client: answers get_team_access with `access`, other calls with `other` (if given). */
export function teamRpc(access: { data: unknown; error: unknown }, other?: (fn: string, args: unknown) => unknown) {
  return (fn: string, args?: unknown) => {
    if (fn === "get_team_access") return { maybeSingle: async () => access };
    if (other) return other(fn, args);
    throw new Error(`Unexpected rpc: ${fn}`);
  };
}
