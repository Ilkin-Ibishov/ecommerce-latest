import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  mockUser: { id: "admin-1" },
  writeAuditSpy: vi.fn(),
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
vi.mock("../../src/middlewares/enforceQuota", () => ({
  enforceQuota: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../src/lib/rpc", () => ({ setProductStockSafe: vi.fn() }));

import productsRouter from "../../src/routes/admin/products";
import { CreateProductSchema, UpdateProductSchema } from "../../src/routes/admin/schemas";

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }>;
  };
}

async function invokeRoute(method: "post" | "patch", path: string, body: unknown, params: Record<string, string> = {}) {
  const stack = (productsRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`${method.toUpperCase()} ${path} not found`);
  let status = 200;
  let respBody: unknown;
  let sent = false;
  const req = { method: method.toUpperCase(), params, query: {}, body, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { respBody = p; sent = true; return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body: respBody as { error?: string } | undefined };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mockAdmin = { from: () => { throw new Error("DB must not be called on invalid input"); } };
});

describe("SF-02/AD-01: Admin product price and original_price API validation", () => {
  it.each([0, -1, -0.01, NaN, Infinity, -Infinity, "10", null, undefined])(
    "CreateProductSchema & POST /admin/products reject invalid price %p with 400 { error }",
    async (badPrice) => {
      expect(CreateProductSchema.safeParse({ slug: "valid-slug", price: badPrice }).success).toBe(false);
      const res = await invokeRoute("post", "/admin/products", { slug: "valid-slug", price: badPrice });
      expect(res.status).toBe(400);
      expect(typeof res.body?.error).toBe("string");
      expect(res.body!.error!.length).toBeGreaterThan(0);
    },
  );

  it.each([0, -5, NaN, Infinity, "20"])(
    "UpdateProductSchema & PATCH /admin/products/:id reject invalid original_price %p with 400 { error }",
    async (badOrig) => {
      expect(UpdateProductSchema.safeParse({ slug: "valid-slug", price: 10, original_price: badOrig }).success).toBe(false);
      const res = await invokeRoute("patch", "/admin/products/:id", { slug: "valid-slug", price: 10, original_price: badOrig }, { id: "prod-1" });
      expect(res.status).toBe(400);
      expect(typeof res.body?.error).toBe("string");
    },
  );

  it("allows null or omitted original_price when price > 0", () => {
    expect(CreateProductSchema.safeParse({ slug: "valid-slug", price: 0.01, original_price: null }).success).toBe(true);
    expect(CreateProductSchema.safeParse({ slug: "valid-slug", price: 12.5 }).success).toBe(true);
  });
});
