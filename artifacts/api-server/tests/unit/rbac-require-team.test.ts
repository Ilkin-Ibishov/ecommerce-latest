import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";
import type { Permission } from "@workspace/common";

vi.mock("../../src/lib/supabase", () => ({ getSupabase: vi.fn(), getAdminSupabase: vi.fn() }));

import * as supabaseLib from "../../src/lib/supabase";
import {
  requireTeam, can, canAny, requirePermission, requireAll, ownerOnly, guard,
} from "../../src/middlewares/requireTeam";
import { permits, routePermission } from "../../src/lib/route-permissions";

/** #538 (rbac-v1.md §9.1, §13.4, S38): the team middleware and the permission checks. */
type FakeRes = Response & { statusCode?: number; body?: unknown };
const res = (): FakeRes => {
  const r = {} as FakeRes;
  r.status = vi.fn((c: number) => { r.statusCode = c; return r; }) as unknown as Response["status"];
  r.json = vi.fn((b: unknown) => { r.body = b; return r; }) as unknown as Response["json"];
  return r;
};
const member = (userRole: "admin" | "staff", keys: Permission[] = []) =>
  ({ userRole, permissions: new Set(keys) }) as unknown as Request;

function mockSession(user: unknown, access: { data: unknown; error: unknown }) {
  vi.mocked(supabaseLib.getSupabase).mockReturnValueOnce({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user }, error: null }) },
  } as unknown as ReturnType<typeof supabaseLib.getSupabase>);
  const rpc = vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue(access) }));
  vi.mocked(supabaseLib.getAdminSupabase).mockReturnValueOnce({ rpc } as unknown as ReturnType<typeof supabaseLib.getAdminSupabase>);
  return rpc;
}
const authed = () => ({ headers: { authorization: "Bearer t" }, log: { error: vi.fn() } }) as unknown as Request;

beforeEach(() => vi.clearAllMocks());

describe("requireTeam", () => {
  it("answers 401 without a token and never reads the role", async () => {
    const r = res();
    const next = vi.fn();
    await requireTeam({ headers: {} } as unknown as Request, r, next as unknown as NextFunction);
    expect(r.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("loads role, store role and keys with one get_team_access call", async () => {
    const rpc = mockSession({ id: "u1" }, {
      data: { role: "staff", store_role_id: "r1", store_role_name: "Satıcı", permissions: ["stock.view", "orders.view", "bogus"] },
      error: null,
    });
    const req = authed();
    const next = vi.fn();
    await requireTeam(req, res(), next as unknown as NextFunction);
    expect(rpc).toHaveBeenCalledWith("get_team_access", { p_user: "u1" });
    expect(next).toHaveBeenCalledOnce();
    expect(req.userRole).toBe("staff");
    expect(req.storeRole).toEqual({ id: "r1", name: "Satıcı" });
    expect([...(req.permissions ?? [])]).toEqual(["stock.view", "orders.view"]);
    expect(req.user).toEqual({ id: "u1" });
    expect(req.admin).toBeDefined();
  });

  it("answers 403 forbidden to a courier, a customer or a user of another store", async () => {
    for (const data of [{ role: "courier", permissions: [] }, { role: "customer", permissions: [] }, null]) {
      mockSession({ id: "u1" }, { data, error: null });
      const r = res();
      const next = vi.fn();
      await requireTeam(authed(), r, next as unknown as NextFunction);
      expect(r.statusCode).toBe(403);
      expect(r.body).toEqual({ error: "forbidden" });
      expect(next).not.toHaveBeenCalled();
    }
  });

  it("answers 500 when the role cannot be read (never 401/403, SHL-004)", async () => {
    mockSession({ id: "u1" }, { data: null, error: { message: "boom", code: "XX000" } });
    const r = res();
    await requireTeam(authed(), r, vi.fn() as unknown as NextFunction);
    expect(r.statusCode).toBe(500);
  });
});

describe("can / canAny", () => {
  it("lets the owner through every key and a member through their own keys only", () => {
    expect(can(member("admin"), "orders.delivery_fee")).toBe(true);
    expect(can(member("staff", ["stock.view"]), "stock.view")).toBe(true);
    expect(can(member("staff", ["stock.view"]), "money.view")).toBe(false);
    expect(can({} as Request, "stock.view")).toBe(false);
    expect(canAny(member("staff", ["counter.view"]), ["orders.view", "counter.view"])).toBe(true);
    expect(canAny(member("staff"), ["orders.view", "counter.view"])).toBe(false);
  });
});

describe("requirePermission / requireAll / ownerOnly", () => {
  const run = (mw: (req: Request, res: Response, next: NextFunction) => void, req: Request) => {
    const r = res();
    const next = vi.fn();
    mw(req, r, next as unknown as NextFunction);
    return { r, next };
  };

  it("requirePermission needs any one key, else 403 missing_permission", () => {
    expect(run(requirePermission("orders.view", "counter.view"), member("staff", ["counter.view"])).next).toHaveBeenCalled();
    const { r, next } = run(requirePermission("orders.view"), member("staff", ["counter.view"]));
    expect(next).not.toHaveBeenCalled();
    expect(r.statusCode).toBe(403);
    expect(r.body).toEqual({ error: "missing_permission" });
  });

  it("requireAll needs every key", () => {
    expect(run(requireAll("stock.adjust", "money.view"), member("staff", ["stock.adjust", "money.view"])).next).toHaveBeenCalled();
    expect(run(requireAll("stock.adjust", "money.view"), member("staff", ["stock.adjust"])).r.body).toEqual({ error: "missing_permission" });
  });

  it("ownerOnly refuses a member with every key with owner_only", () => {
    expect(run(ownerOnly, member("admin")).next).toHaveBeenCalled();
    const { r } = run(ownerOnly, member("staff", ["employees.manage", "money.out"]));
    expect(r.statusCode).toBe(403);
    expect(r.body).toEqual({ error: "owner_only" });
  });
});

describe("guard(\"METHOD /path\")", () => {
  const call = (key: string, req: Request) => {
    const r = res();
    const next = vi.fn();
    guard(key)(req, r, next as unknown as NextFunction);
    return { r, next };
  };

  it("reads the registry: any-of, all-of, OWNER and TEAM", () => {
    expect(call("GET /admin/reservations", member("staff", ["counter.view"])).next).toHaveBeenCalled();
    expect(call("DELETE /admin/comments/:id", member("staff", ["reviews.moderate"])).r.body).toEqual({ error: "missing_permission" });
    expect(call("DELETE /admin/comments/:id", member("staff", ["reviews.moderate", "storefront.manage"])).next).toHaveBeenCalled();
    expect(call("PUT /admin/counter/settings", member("staff", ["counter.manage"])).r.body).toEqual({ error: "owner_only" });
    expect(call("PUT /admin/counter/settings", member("admin")).next).toHaveBeenCalled();
    expect(call("GET /admin/inbox", member("staff")).next).toHaveBeenCalled();
  });

  it("carries its key for the router walk and throws for an unknown key", () => {
    expect(guard("GET /admin/bank").routeKey).toBe("GET /admin/bank");
    expect(() => guard("GET /admin/nowhere")).toThrow(/No ROUTE_PERMISSIONS entry/);
  });

  it("applies a key removed from the role on the next request (T6, unit level)", () => {
    const req = member("staff", ["orders.view"]);
    expect(call("GET /admin/couriers", req).next).toHaveBeenCalled();
    req.permissions = new Set(); // requireTeam reloads the keys on every request
    expect(call("GET /admin/couriers", req).r.statusCode).toBe(403);
  });
});

describe("permits", () => {
  it("binds + tighter than |", () => {
    const has = (keys: Permission[]) => ({ owner: false, has: (p: Permission) => keys.includes(p) });
    expect(permits("stock.view|products.manage+money.view", has(["products.manage"]))).toBe(false);
    expect(permits("stock.view|products.manage+money.view", has(["products.manage", "money.view"]))).toBe(true);
    expect(permits("stock.view|products.manage+money.view", has(["stock.view"]))).toBe(true);
    expect(permits("OWNER", has(["money.out"]))).toBe(false);
    expect(routePermission("GET /admin/me")).toBe("TEAM");
  });
});
