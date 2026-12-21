import { describe, it, expect, vi, beforeEach } from "vitest";
import couponsRouter, { buildCouponPatchPayload } from "../../src/routes/admin/coupons";

const mocks = vi.hoisted(() => ({
  insertResult: {
    data: { id: "c-new" } as { id: string } | null,
    error: null as { code?: string; message: string } | null,
  },
  updatePayloadSpy: vi.fn(),
  updateResult: {
    data: { id: "c-1" } as { id: string } | null,
    error: null as { code?: string; message: string } | null,
  },
  deleteResult: {
    data: { id: "c-1" } as { id: string } | null,
    error: null as { code?: string; message: string } | null,
  },
  writeAuditSpy: vi.fn(),
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (
    req: { user?: { id: string }; admin?: unknown },
    _res: unknown,
    next: () => void,
  ) => {
    req.user = { id: "admin-1" };
    req.admin = {
      from: () => ({
        insert: () => ({
          select: () => ({
            single: async () => mocks.insertResult,
          }),
        }),
        update: (payload: Record<string, unknown>) => {
          mocks.updatePayloadSpy(payload);
          return {
            eq: () => ({
              select: () => ({
                maybeSingle: async () => mocks.updateResult,
              }),
            }),
          };
        },
        delete: () => ({
          eq: () => ({
            select: () => ({
              maybeSingle: async () => mocks.deleteResult,
            }),
          }),
        }),
      }),
    };
    next();
  },
}));

vi.mock("../../src/lib/audit", () => ({
  writeAudit: mocks.writeAuditSpy,
}));

interface MockLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }>;
  };
}

async function runCouponsRoute(
  method: "POST" | "PATCH" | "DELETE",
  routePath: string,
  reqOverrides: Record<string, unknown>,
) {
  const stack = (couponsRouter as unknown as { stack: MockLayer[] }).stack;
  const layer = stack.find((l) => l.route?.path === routePath && l.route.methods[method.toLowerCase()]);
  if (!layer?.route) throw new Error(`Route not found: ${method} ${routePath}`);
  let statusCode = 200;
  let jsonBody: unknown = undefined;
  const res = {
    status(code: number) { statusCode = code; return this; },
    json(body: unknown) { jsonBody = body; return this; },
  };
  const req = { headers: {}, params: {}, query: {}, body: {}, ...reqOverrides };
  for (const h of layer.route.stack) {
    let advanced = false;
    await h.handle(req, res, (err?: unknown) => { if (err) throw err; advanced = true; });
    if (!advanced) break;
  }
  return { status: statusCode, json: jsonBody as Record<string, unknown> };
}

describe("ORD-004 & API-006: Admin coupons partial PATCH and DB error checks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.insertResult = { data: { id: "c-new" }, error: null };
    mocks.updateResult = { data: { id: "c-1" }, error: null };
    mocks.deleteResult = { data: { id: "c-1" }, error: null };
  });

  it("buildCouponPatchPayload only includes fields present in the partial payload", () => {
    const payload = buildCouponPatchPayload({ description: "Summer sale" });
    expect(payload).toEqual({ description: "Summer sale" });
    expect("max_uses_per_user" in payload).toBe(false);
    expect("scope" in payload).toBe(false);
    expect("scope_ids" in payload).toBe(false);
    expect("starts_at" in payload).toBe(false);
    expect("expires_at" in payload).toBe(false);
  });

  it("PATCH /admin/coupons/:id { description: 'x' } leaves unrelated columns untouched", async () => {
    const res = await runCouponsRoute("PATCH", "/admin/coupons/:id", {
      params: { id: "c-1" },
      body: { description: "x" },
    });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ success: true });
    expect(mocks.updatePayloadSpy).toHaveBeenCalledWith({ description: "x" });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "update_coupon", entityId: "c-1" }),
    );
  });

  it("PATCH /admin/coupons/:id returns 404 when no coupon matches and writes no audit", async () => {
    mocks.updateResult = { data: null, error: null };
    const res = await runCouponsRoute("PATCH", "/admin/coupons/:id", {
      params: { id: "00000000-0000-4000-8000-000000000000" },
      body: { description: "x" },
    });
    expect(res.status).toBe(404);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("PATCH /admin/coupons/:id returns 409 on duplicate code constraint error", async () => {
    mocks.updateResult = { data: null, error: { code: "23505", message: "duplicate key" } };
    const res = await runCouponsRoute("PATCH", "/admin/coupons/:id", {
      params: { id: "c-1" },
      body: { code: "DUP" },
    });
    expect(res.status).toBe(409);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("POST /admin/coupons maps 23505 to 409 and unexpected DB errors to 500 without audit", async () => {
    mocks.insertResult = { data: null, error: { code: "23505", message: "duplicate" } };
    const dup = await runCouponsRoute("POST", "/admin/coupons", {
      body: { code: "SAVE10", discount_type: "percentage", discount_value: 10 },
    });
    expect(dup.status).toBe(409);

    mocks.insertResult = { data: null, error: { code: "XX000", message: "db error" } };
    const fail = await runCouponsRoute("POST", "/admin/coupons", {
      body: { code: "SAVE10", discount_type: "percentage", discount_value: 10 },
    });
    expect(fail.status).toBe(500);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("DELETE /admin/coupons/:id returns 404 when missing and 409 on FK constraint without audit", async () => {
    mocks.deleteResult = { data: null, error: null };
    const missing = await runCouponsRoute("DELETE", "/admin/coupons/:id", {
      params: { id: "00000000-0000-4000-8000-000000000000" },
    });
    expect(missing.status).toBe(404);

    mocks.deleteResult = { data: null, error: { code: "23503", message: "fk violation" } };
    const fk = await runCouponsRoute("DELETE", "/admin/coupons/:id", {
      params: { id: "c-1" },
    });
    expect(fk.status).toBe(409);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });
});
