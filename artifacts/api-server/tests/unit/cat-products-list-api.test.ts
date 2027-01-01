import { describe, it, expect, vi, beforeEach } from "vitest";
import productsRouter from "../../src/routes/admin/products";

const mocks = vi.hoisted(() => ({ mockAdmin: null as unknown }));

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

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }> };
}

async function invokeGetProducts(query: Record<string, string>) {
  const stack = (productsRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === "/admin/products" && l.route.methods.get);
  if (!layer?.route) throw new Error("GET /admin/products not found");
  let status = 200;
  let body: unknown;
  let sent = false;
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const req = { method: "GET", params: {}, query, body: {}, headers: {}, log };
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; sent = true; return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body, log };
}

function makeListAdmin(
  rows: Array<Record<string, unknown>>,
  lowSignalRows: Array<{ product_id: string }> = [],
  availResult: Array<{ product_id: string; variant_id: string; reserved_quantity: number }> | { data: null; error: { message: string } } = [],
) {
  let selectedCols = "";
  const inCalls: Array<{ col: string; vals: unknown[] }> = [];
  const makeChain = (table: string) => {
    const result = table === "product_variant_availability"
      ? (Array.isArray(availResult) ? { data: availResult, error: null } : availResult)
      : { data: rows, count: rows.length, error: null };
    const chain: Record<string, unknown> = {
      ilike: () => chain,
      eq: () => chain,
      in: (col: string, vals: unknown[]) => {
        if (table === "products") inCalls.push({ col, vals });
        return chain;
      },
      order: () => chain,
      range: async () => result,
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
    };
    return chain;
  };
  return {
    admin: {
      from: (table: string) => {
        if (table !== "products" && table !== "product_variant_availability") {
          throw new Error(`Unexpected table: ${table}`);
        }
        return {
          select: (cols: string) => {
            if (table === "products") selectedCols = cols;
            return makeChain(table);
          },
        };
      },
      rpc: async (fn: string) => {
        if (fn === "get_low_stock_signals") return { data: lowSignalRows, error: null };
        throw new Error(`Unexpected rpc: ${fn}`);
      },
    },
    getSelectedCols: () => selectedCols,
    inCalls,
  };
}

const makeRow = (id: string, variants: Array<{ id: string; on_hand: number; is_default?: boolean }>, sort_order = 1) => ({
  id, slug: id, sku: null, price: 20, is_featured: false, is_on_sale: false, is_deal_of_day: false,
  brand: null, sort_order, product_images: [], product_translations: [{ lang_code: "az", title: id }],
  product_categories: [], product_variants: variants,
});

beforeEach(() => vi.clearAllMocks());

describe("CAT-003 API: GET /admin/products aggregates variant on_hand, filters and sorts", () => {
  it("sums product_variants.on_hand, computes variant_count, and never selects legacy products.stock", async () => {
    const mock = makeListAdmin([
      makeRow("p-1", [{ id: "v-1", on_hand: 3, is_default: true }, { id: "v-2", on_hand: 4, is_default: false }]),
    ]);
    mocks.mockAdmin = mock.admin;

    const res = await invokeGetProducts({ page: "1", pageSize: "25" });
    expect(res.status).toBe(200);
    expect(mock.getSelectedCols()).not.toMatch(/\bstock\b/);
    const body = res.body as { products: Array<{ id: string; on_hand: number; variant_count: number }>; total: number };
    expect(body.total).toBe(1);
    expect(body.products[0]).toMatchObject({ id: "p-1", on_hand: 7, variant_count: 2 });
  });

  it("filters out_of_stock by summed variant on_hand === 0 and sorts by real on_hand", async () => {
    const mock = makeListAdmin([
      makeRow("p-zero", [{ id: "v-z", on_hand: 0 }], 1),
      makeRow("p-low", [{ id: "v-l", on_hand: 2 }], 2),
      makeRow("p-high", [{ id: "v-h1", on_hand: 10 }, { id: "v-h2", on_hand: 5 }], 3),
    ]);
    mocks.mockAdmin = mock.admin;

    const outRes = await invokeGetProducts({ flag: "out_of_stock" });
    expect(outRes.status).toBe(200);
    expect((outRes.body as { products: Array<{ id: string }> }).products.map((p) => p.id)).toEqual(["p-zero"]);

    const sortedRes = await invokeGetProducts({ sort: "stock", dir: "desc" });
    expect(sortedRes.status).toBe(200);
    expect((sortedRes.body as { products: Array<{ id: string; on_hand: number }> }).products.map((p) => [p.id, p.on_hand])).toEqual([
      ["p-high", 15],
      ["p-low", 2],
      ["p-zero", 0],
    ]);
  });

  it("filters low_stock using get_low_stock_signals RPC instead of hardcoded < 10", async () => {
    const mock = makeListAdmin([makeRow("p-signal", [{ id: "v-s", on_hand: 12 }]) ], [{ product_id: "p-signal" }]);
    mocks.mockAdmin = mock.admin;

    const res = await invokeGetProducts({ flag: "low_stock" });
    expect(res.status).toBe(200);
    expect(mock.inCalls).toEqual([{ col: "id", vals: ["p-signal"] }, { col: "status", vals: ["active", "hidden"] }]);
    expect((res.body as { products: Array<{ id: string }> }).products.map((p) => p.id)).toEqual(["p-signal"]);
  });

  // #658: archived products leave the default list and have a filter of their own; each item carries its status.
  it("lists active and hidden products by default, archived ones only under status=archived", async () => {
    const mock = makeListAdmin([{ ...makeRow("p-hidden", [{ id: "v-h", on_hand: 1 }]), status: "hidden" }]);
    mocks.mockAdmin = mock.admin;
    const res = await invokeGetProducts({});
    expect(res.status).toBe(200);
    expect(mock.inCalls).toEqual([{ col: "status", vals: ["active", "hidden"] }]);
    expect((res.body as { products: Array<{ status: string }> }).products[0]!.status).toBe("hidden");
    expect(mock.getSelectedCols()).toContain("status");

    const archived = makeListAdmin([]);
    mocks.mockAdmin = archived.admin;
    await invokeGetProducts({ status: "archived" });
    expect(archived.inCalls).toEqual([]);
  });

  it("aggregates reserved_quantity from product_variant_availability for active variants (#713)", async () => {
    const mock = makeListAdmin(
      [
        makeRow("p-1", [
          { id: "v-1", on_hand: 70 },
          { id: "v-2", on_hand: 5 },
          { id: "v-arch", on_hand: 10, archived_at: "2026-12-01T00:00:00Z" } as { id: string; on_hand: number },
        ]),
        makeRow("p-2", [{ id: "v-3", on_hand: 12 }]),
      ],
      [],
      [
        { product_id: "p-1", variant_id: "v-1", reserved_quantity: 2 },
        { product_id: "p-1", variant_id: "v-2", reserved_quantity: 1 },
        { product_id: "p-1", variant_id: "v-arch", reserved_quantity: 9 },
      ],
    );
    mocks.mockAdmin = mock.admin;

    const res = await invokeGetProducts({});
    expect(res.status).toBe(200);
    const body = res.body as { products: Array<{ id: string; on_hand: number; reserved_quantity: number | null }> };
    expect(body.products).toEqual([
      expect.objectContaining({ id: "p-1", on_hand: 75, reserved_quantity: 3 }),
      expect.objectContaining({ id: "p-2", on_hand: 12, reserved_quantity: 0 }),
    ]);
  });

  it("attaches reserved_quantity on the post-processed path (sort=name)", async () => {
    const mock = makeListAdmin(
      [
        makeRow("p-b", [{ id: "v-b", on_hand: 10 }]),
        makeRow("p-a", [{ id: "v-a", on_hand: 5 }]),
      ],
      [],
      [{ product_id: "p-a", variant_id: "v-a", reserved_quantity: 2 }],
    );
    mocks.mockAdmin = mock.admin;

    const res = await invokeGetProducts({ sort: "name", dir: "asc" });
    expect(res.status).toBe(200);
    const body = res.body as { products: Array<{ id: string; reserved_quantity: number | null }> };
    expect(body.products).toEqual([
      expect.objectContaining({ id: "p-a", reserved_quantity: 2 }),
      expect.objectContaining({ id: "p-b", reserved_quantity: 0 }),
    ]);
  });

  it("returns reserved_quantity: null and logs a warning when availability query fails", async () => {
    const mock = makeListAdmin(
      [makeRow("p-1", [{ id: "v-1", on_hand: 10 }])],
      [],
      { data: null, error: { message: "boom" } },
    );
    mocks.mockAdmin = mock.admin;

    const res = await invokeGetProducts({});
    expect(res.status).toBe(200);
    const body = res.body as { products: Array<{ id: string; reserved_quantity: number | null }> };
    expect(body.products[0]).toMatchObject({ id: "p-1", reserved_quantity: null });
    expect(res.log.warn).toHaveBeenCalledWith(
      { err: { message: "boom" } },
      "Failed to load reserved quantities for admin products list",
    );
  });
});
