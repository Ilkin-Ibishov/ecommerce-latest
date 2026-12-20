import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    next();
  },
}));
vi.mock("../../src/middlewares/enforceQuota", () => ({
  enforceQuota: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("../../src/lib/rpc", () => ({ setProductStockSafe: vi.fn() }));

import productsRouter from "../../src/routes/admin/products";

async function invokeProductsPost(body: unknown) {
  const stack = (productsRouter as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (e?: unknown) => void) => unknown }> } }> }).stack;
  const layer = stack.find((l) => l.route?.path === "/admin/products" && l.route.methods.post);
  if (!layer?.route) throw new Error("POST /admin/products missing");
  let status = 200;
  let respBody: unknown;
  let sent = false;
  const res = { status(c: number) { status = c; return this; }, json(b: unknown) { respBody = b; sent = true; return this; } };
  const req = { method: "POST", params: {}, query: {}, body, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  for (const h of layer.route.stack) {
    if (sent) break;
    let next = false;
    await h.handle(req, res, () => { next = true; });
    if (!next && !sent) break;
  }
  return { status, body: respBody };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mockAdmin = null;
});

describe("CAT-016 API: POST /admin/products price and duplicate slug checks", () => {
  it("rejects original_price <= price with 400 and maps duplicate slug 23505 to 409", async () => {
    const apiBadPrice = await invokeProductsPost({ slug: "valid-slug", price: 20, original_price: 15 });
    expect(apiBadPrice.status).toBe(400);

    mocks.mockAdmin = {
      rpc: async () => ({ data: null, error: { code: "23505", message: 'duplicate key value violates unique constraint "products_slug_key"' } }),
    };
    const apiDupSlug = await invokeProductsPost({ slug: "dup-slug", price: 20 });
    expect(apiDupSlug.status).toBe(409);
    expect((apiDupSlug.body as { error: string }).error).toContain("slug is already in use");
  });
});
