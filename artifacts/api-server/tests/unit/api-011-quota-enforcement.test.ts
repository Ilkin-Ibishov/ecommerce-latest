import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Request, Response, NextFunction } from "express";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  mockUser: { id: "11111111-1111-4111-8111-111111111111" },
  limits: { products: 5, admin_users: 2 } as Record<string, number> | null,
  usage: { products: 5, admin_users: 2 } as Record<string, number>,
  countDbError: null as { message: string } | null,
  fetchLimitsThrows: false,
  rpcMock: vi.fn(),
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = mocks.mockUser;
    next();
  },
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    from: (table: string) => ({
      // The store scope adds .eq("store_id", ...) to every count query.
      select: () =>
        table === "products"
          ? { eq: async () => ({ count: mocks.countDbError ? null : mocks.usage.products, error: mocks.countDbError }) }
          : { eq: () => ({ eq: async () => ({ count: mocks.countDbError ? null : mocks.usage.admin_users, error: mocks.countDbError }) }) },
    }),
    // #658: products are counted by the database's plan_product_count.
    rpc: async (fn: string) =>
      fn === "plan_product_count"
        ? { data: mocks.countDbError ? null : mocks.usage.products, error: mocks.countDbError }
        : { data: null, error: { message: `unexpected rpc ${fn}` } },
  }),
}));

vi.mock("../../src/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("../../src/lib/rpc", () => ({ setProductStockSafe: vi.fn() }));
// These tests cover the control-plane limits; the store's own plan (S15, checked first) sets no limit here.
vi.mock("../../src/lib/platform/plan-io", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/platform/plan-io")>()),
  loadPlanState: vi.fn(async () => ({ state: "none", plan: null, limits: null })),
  writePlanLimits: vi.fn(async () => undefined),
}));

import * as quotaIo from "../../src/lib/store-hooks/quota-io";
import { checkQuota } from "../../src/middlewares/enforceQuota";
import productsRouter from "../../src/routes/admin/products";
import usersRouter from "../../src/routes/admin/users";

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }> };
}

async function invoke(router: unknown, method: "post" | "patch", path: string, opts: { params?: Record<string, string>; body?: unknown }) {
  const stack = (router as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`${method.toUpperCase()} ${path} missing`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { method: method.toUpperCase(), params: opts.params ?? {}, query: {}, body: opts.body ?? {}, headers: {}, store: { id: "s1", slug: "s", status: "active" }, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } } as unknown as Request;
  const res = { status(c: number) { status = c; return this; }, json(p: unknown) { body = p; sent = true; return this; } } as unknown as Response;
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body };
}

describe("API-011: plan quota enforcement on duplicate, admin users, and count errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.PLATFORM_QUOTA_URL = "http://mock-cp/quota";
    mocks.limits = { products: 5, admin_users: 2 };
    mocks.usage = { products: 5, admin_users: 2 };
    mocks.countDbError = null;
    mocks.fetchLimitsThrows = false;
    vi.spyOn(quotaIo, "fetchQuotaLimits").mockImplementation(async () => {
      if (mocks.fetchLimitsThrows) throw new Error("cp unreachable");
      return mocks.limits;
    });
  });

  afterEach(() => {
    delete process.env.PLATFORM_QUOTA_URL;
    vi.restoreAllMocks();
  });

  it("blocks POST /admin/products/:id/duplicate with 403 when products usage equals limit", async () => {
    mocks.mockAdmin = {
      from: () => {
        throw new Error("Should not query product after quota rejection");
      },
    };
    const res = await invoke(productsRouter, "post", "/admin/products/:id/duplicate", {
      params: { id: "prod-1" },
    });
    expect(res.status).toBe(403);
    expect((res.body as { error: string }).error).toMatch(/Quota exceeded/i);
  });

  it("refuses promoting a user to admin (400: one owner per store, S2) while allowing staff promotion", async () => {
    const targetId = "22222222-2222-4222-8222-222222222222";
    mocks.rpcMock.mockResolvedValue({ data: "customer", error: null });
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "users") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: targetId, phone: "+994501112233", role: "customer" },
                  error: null,
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
      rpc: mocks.rpcMock,
    };

    const adminRes = await invoke(usersRouter, "patch", "/admin/users/:id/role", {
      params: { id: targetId },
      body: { role: "admin" },
    });
    expect(adminRes.status).toBe(400);
    expect(mocks.rpcMock).not.toHaveBeenCalled();

    const staffRes = await invoke(usersRouter, "patch", "/admin/users/:id/role", {
      params: { id: targetId },
      body: { role: "staff" },
    });
    expect(staffRes.status).toBe(200);
    expect(mocks.rpcMock).toHaveBeenCalledTimes(1);
  });

  it("refuses POST /admin/users with role=admin (400: one owner per store, S2) while allowing role=staff", async () => {
    const existingId = "33333333-3333-4333-8333-333333333333";
    mocks.rpcMock.mockResolvedValue({ error: null });
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "users") {
          return {
            select: () => ({
              in: async () => ({
                data: [{ id: existingId, phone: "+994501234567", full_name: "Staff", role: "customer" }],
                error: null,
              }),
              // #538: after the change the route reads the member's store role (none here).
              eq: () => ({ maybeSingle: async () => ({ data: { store_role_id: null }, error: null }) }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
      rpc: mocks.rpcMock,
    };

    const adminCreate = await invoke(usersRouter, "post", "/admin/users", {
      body: { phone: "+994501234567", role: "admin" },
    });
    expect(adminCreate.status).toBe(400);
    expect(mocks.rpcMock).not.toHaveBeenCalled();

    const staffCreate = await invoke(usersRouter, "post", "/admin/users", {
      body: { phone: "+994501234567", role: "staff" },
    });
    expect(staffCreate.status).toBe(200);
    expect(mocks.rpcMock).toHaveBeenCalledTimes(1);
  });

  it("throws QuotaCountError on DB count failure and fails closed (503) instead of treating usage as 0", async () => {
    mocks.countDbError = { message: "db connection lost" };
    await expect(quotaIo.countLiveUsage("products", "s1")).rejects.toBeInstanceOf(quotaIo.QuotaCountError);

    const decision = await checkQuota("s1", "products");
    expect(decision).toEqual({
      allowed: false,
      httpStatus: 503,
      error: "Quota check unavailable",
    });

    mocks.countDbError = null;
    mocks.fetchLimitsThrows = true;
    expect(await checkQuota("s1", "products")).toEqual({ allowed: true });
  });
});
