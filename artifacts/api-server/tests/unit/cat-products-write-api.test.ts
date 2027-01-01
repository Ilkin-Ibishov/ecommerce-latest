import { describe, it, expect, vi, beforeEach } from "vitest";
import productsRouter from "../../src/routes/admin/products";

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

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }> };
}

async function invokePatch(path: string, params: Record<string, string>, body: unknown) {
  const stack = (productsRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods.patch);
  if (!layer?.route) throw new Error(`PATCH ${path} not found`);
  let status = 200;
  let respBody: unknown;
  let sent = false;
  const req = { method: "PATCH", params, query: {}, body, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = { status(c: number) { status = c; return this; }, json(p: unknown) { respBody = p; sent = true; return this; } };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    let nextErr: unknown;
    await h.handle(req, res, (e?: unknown) => { nextCalled = true; nextErr = e; });
    if (nextErr) throw nextErr;
    if (!nextCalled && !sent) break;
  }
  return { status, body: respBody };
}

beforeEach(() => vi.clearAllMocks());

describe("CAT-006 & CAT-007 API: PATCH /admin/products/:id pre-validation, 404, image preservation", () => {
  it("preserves product_images when images key is omitted from PATCH body", async () => {
    const rpcPayloads: Array<Record<string, unknown>> = [];
    mocks.mockAdmin = {
      rpc: async (_fn: string, params: Record<string, unknown>) => {
        rpcPayloads.push(params);
        return { data: "p-1", error: null };
      },
      from: (table: string) => {
        throw new Error(`Unexpected non-atomic write on ${table}`);
      },
    };
    const res = await invokePatch("/admin/products/:id", { id: "p-1" }, { slug: "sample", price: 55, translations: [{ lang_code: "az", title: "Updated" }] });
    expect(res.status).toBe(200);
    const payload = rpcPayloads[0]?.p_payload as Record<string, unknown>;
    expect("images" in payload).toBe(false);
  });

  it("strips images from PATCH body so admin_save_product never wipes product_images.variant_id (#754 H4)", async () => {
    const rpcPayloads: Array<Record<string, unknown>> = [];
    mocks.mockAdmin = {
      rpc: async (_fn: string, params: Record<string, unknown>) => {
        rpcPayloads.push(params);
        return { data: "p-1", error: null };
      },
      from: (t: string) => { throw new Error(`Must not touch ${t}`); },
    };
    const res = await invokePatch("/admin/products/:id", { id: "p-1" }, {
      slug: "sample", price: 55,
      images: [{ url: "https://cdn.example.com/a.jpg" }, { url: "https://cdn.example.com/a.jpg" }],
    });
    expect(res.status).toBe(200);
    const payload = rpcPayloads[0]?.p_payload as Record<string, unknown>;
    expect("images" in payload).toBe(false);
  });

  it("rejects invalid or duplicate lang_code with 400 before deleting product_translations", async () => {
    mocks.mockAdmin = { from: (t: string) => { throw new Error(`Must not touch ${t}`); } };
    const badLang = await invokePatch("/admin/products/:id", { id: "p-1" }, {
      slug: "sample", price: 55, translations: [{ lang_code: "fr", title: "Bonjour" }],
    });
    expect(badLang.status).toBe(400);

    const dupLang = await invokePatch("/admin/products/:id", { id: "p-1" }, {
      slug: "sample", price: 55, translations: [{ lang_code: "az", title: "A" }, { lang_code: "az", title: "B" }],
    });
    expect(dupLang.status).toBe(400);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("rejects invalid or missing category_id with 400 and leaves existing categories untouched", async () => {
    const deleted: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "categories") return { select: () => ({ in: async () => ({ data: [], error: null }) }) };
        return {
          delete: () => { deleted.push(table); return { eq: async () => ({ error: null }) }; },
          update: () => { throw new Error(`Must not update ${table}`); },
        };
      },
    };
    const r1 = await invokePatch("/admin/products/:id", { id: "p-1" }, { slug: "s", price: 55, category_ids: ["not-a-uuid"] });
    const r2 = await invokePatch("/admin/products/:id", { id: "p-1" }, { slug: "s", price: 55, category_ids: ["11111111-1111-4111-8111-111111111111"] });
    // S12b: one category per product.
    const r3 = await invokePatch("/admin/products/:id", { id: "p-1" }, {
      slug: "s", price: 55,
      category_ids: ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"],
    });
    expect(r1.status).toBe(400);
    expect(r2.status).toBe(400);
    expect(r3.status).toBe(400);
    expect(r3.body).toMatchObject({ error: "A product belongs to one category" });
    expect(deleted).toEqual([]);
  });

  it("returns 404 when product id does not exist", async () => {
    mocks.mockAdmin = {
      rpc: async () => ({ data: null, error: { code: "ST016", message: "Product not found" } }),
      from: (t: string) => {
        throw new Error(`Unexpected table: ${t}`);
      },
    };
    const res = await invokePatch("/admin/products/:id", { id: "00000000-0000-4000-8000-000000000000" }, { slug: "missing", price: 10 });
    expect(res.status).toBe(404);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });
});
