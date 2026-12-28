import { describe, it, expect, vi, beforeEach } from "vitest";
import productsRouter from "../../src/routes/admin/products";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  mockUser: { id: "user-1" },
  permissions: ["products.view", "products.manage", "money.view"] as string[],
  writeAuditSpy: vi.fn(),
}));

vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/middlewares/requireTeam")>();
  return {
    ...actual,
    requireTeam: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
      req.admin = mocks.mockAdmin;
      req.user = mocks.mockUser;
      req.teamPermissions = new Set(mocks.permissions);
      req.isOwner = mocks.permissions.includes("money.view") && mocks.permissions.includes("products.manage");
      next();
    },
    guard: () => (_req: unknown, _res: unknown, next: () => void) => next(),
    can: (req: { teamPermissions?: Set<string> }, key: string) => req.teamPermissions?.has(key) ?? false,
  };
});
vi.mock("../../src/middlewares/enforceQuota", () => ({
  enforceQuota: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }> };
}

async function postProduct(body: unknown) {
  const stack = (productsRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === "/admin/products" && l.route.methods.post);
  if (!layer?.route) throw new Error("POST /admin/products not found");
  let status = 200;
  let respBody: unknown;
  let sent = false;
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const req = { method: "POST", params: {}, query: {}, body, headers: {}, log };
  const res = { status(c: number) { status = c; return this; }, json(p: unknown) { respBody = p; sent = true; return this; } };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body: respBody, log };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.permissions = ["products.view", "products.manage", "money.view"];
});

describe("POST /admin/products matrix guards (#754 audit)", () => {
  it("refuses matrix creation without money.view (403)", async () => {
    mocks.permissions = ["products.view", "products.manage"];
    mocks.mockAdmin = { rpc: vi.fn(), from: () => { throw new Error("should not touch DB"); } };
    const res = await postProduct({
      slug: "teddy",
      price: 25,
      option_types: [{ name: "Ölçü", values: ["30 sm"] }],
      variants: [{ option_values: ["30 sm"], price: 25, cost_price: 10 }],
    });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "missing_permission" });
  });

  it("refuses option_types without variants (400, M-5)", async () => {
    mocks.mockAdmin = { rpc: vi.fn(), from: () => { throw new Error("should not touch DB"); } };
    const res = await postProduct({
      slug: "teddy",
      price: 25,
      option_types: [{ name: "Ölçü", values: ["30 sm"] }],
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "variants_required" });
  });

  it("blocks original_price <= variants[0].price (400, H-1)", async () => {
    mocks.mockAdmin = { rpc: vi.fn(), from: () => { throw new Error("should not touch DB"); } };
    const res = await postProduct({
      slug: "teddy",
      price: 50,
      original_price: 80,
      is_on_sale: true,
      option_types: [{ name: "Ölçü", values: ["30 sm"] }],
      variants: [{ option_values: ["30 sm"], price: 100, cost_price: 40 }],
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "invalid_original_price" });
  });

  it("logs cleanup failure when partial product delete fails (C-1)", async () => {
    mocks.mockAdmin = {
      rpc: async () => ({ data: "prod-1", error: null }),
      from: (table: string) => {
        if (table === "product_variants") {
          return { select: () => ({ eq: () => ({ eq: () => ({ single: async () => ({ data: null, error: { code: "PGRST116", message: "missing" } }) }) }) }) };
        }
        if (table === "products") {
          return { delete: () => ({ eq: async () => ({ error: { message: "delete failed" } }) }) };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await postProduct({
      slug: "teddy",
      price: 25,
      option_types: [{ name: "Ölçü", values: ["30 sm"] }],
      variants: [{ option_values: ["30 sm"], price: 25, cost_price: 10 }],
    });
    expect(res.status).toBe(404);
    expect(res.log.error).toHaveBeenCalledWith(expect.objectContaining({ product_id: "prod-1" }), "failed_to_cleanup_partial_product");
  });
});
