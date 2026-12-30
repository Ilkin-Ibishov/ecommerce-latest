import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import http from "node:http";

// #707: route-level tests for GET /api/search/suggest fuzzy fallback.
vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const searchProductsMock = vi.fn();
vi.mock("../../src/lib/rpc", () => ({
  searchProducts: (...args: unknown[]) => searchProductsMock(...args),
}));

type QueryCall = { table: string; filters: Array<[string, ...unknown[]]>; orderBy?: string; limit?: number };
let queryCalls: QueryCall[] = [];
let mockProductsResult: { data: unknown; error: unknown } = { data: [], error: null };
let mockCategoriesResult: { data: unknown; error: unknown } = { data: [], error: null };
let mockImagesResult: { data: unknown; error: unknown } = { data: [], error: null };

function makeBuilder(table: string) {
  const call: QueryCall = { table, filters: [] };
  queryCalls.push(call);
  const resolveResult = () => {
    if (table === "products") return Promise.resolve(mockProductsResult);
    if (table === "category_translations") return Promise.resolve(mockCategoriesResult);
    if (table === "product_images") return Promise.resolve(mockImagesResult);
    return Promise.resolve({ data: [], error: null });
  };
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: (col: string, val: unknown) => { call.filters.push(["eq", col, val]); return builder; },
    gt: (col: string, val: unknown) => { call.filters.push(["gt", col, val]); return builder; },
    in: (col: string, val: unknown) => { call.filters.push(["in", col, val]); return builder; },
    order: (col: string) => { call.orderBy = col; return builder; },
    limit: (n: number) => { call.limit = n; return builder; },
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
      resolveResult().then(onFulfilled, onRejected),
  };
  return builder;
}

const fakeDb = { from: (table: string) => makeBuilder(table) };
vi.mock("../../src/lib/store-db", () => ({
  storeDb: () => fakeDb,
}));

const { default: searchRouter } = await import("../../src/routes/search");

function requestJson(path: string): Promise<{ status: number; body: any }> {
  const app = express();
  app.use((req: any, _res, next) => {
    req.log = { warn: vi.fn(), info: vi.fn(), error: vi.fn() };
    next();
  });
  app.use("/api", searchRouter);

  return new Promise((resolve, reject) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("no server address"));
        return;
      }
      const req = http.get(
        { hostname: "127.0.0.1", port: addr.port, path },
        (res) => {
          let raw = "";
          res.setEncoding("utf8");
          res.on("data", (chunk) => { raw += chunk; });
          res.on("end", () => {
            server.close();
            resolve({ status: res.statusCode ?? 0, body: JSON.parse(raw) });
          });
        },
      );
      req.on("error", (err) => { server.close(); reject(err); });
    });
  });
}

beforeEach(() => {
  queryCalls = [];
  searchProductsMock.mockReset();
  mockProductsResult = {
    data: [
      { id: "p1", slug: "hediyye-qutusu", price: 60, brand: "Zqgold", product_translations: [{ lang_code: "az", title: "Qızılı Hədiyyə Qutusu", description: "Şokolad" }] },
      { id: "p2", slug: "qizil-uzuk", price: 120, brand: null, product_translations: [{ lang_code: "az", title: "Qızıl Üzük", description: null }] },
      { id: "p-no-az", slug: "only-en", price: 50, brand: null, product_translations: [{ lang_code: "en", title: "Gift Hədiyyə", description: null }] },
      { id: "p-zero", slug: "zero-price", price: 0, brand: null, product_translations: [{ lang_code: "az", title: "Hədiyyə Pulsuz", description: null }] },
    ],
    error: null,
  };
  mockCategoriesResult = {
    data: [
      { category_id: "c1", title: "Hədiyyə Qutuları", categories: { id: "c1", slug: "hediyye-qutulari" } },
      { category_id: "c2", title: "Qızıl Bəzəklər", categories: { id: "c2", slug: "qizil-bezekler" } },
    ],
    error: null,
  };
  mockImagesResult = {
    data: [
      { product_id: "p1", url: "https://cdn.example/p1-b.jpg", sort_order: 2 },
      { product_id: "p1", url: "https://cdn.example/p1-a.jpg", sort_order: 1 },
    ],
    error: null,
  };
});

describe("GET /api/search/suggest (#707)", () => {
  it("keeps exact search_products hits without querying the fallback products table", async () => {
    searchProductsMock.mockResolvedValue({
      data: [{ id: "p1", slug: "hediyye-qutusu", title: "Qızılı Hədiyyə Qutusu", price: 60 }],
      error: null,
    });
    const res = await requestJson("/api/search/suggest?q=hediyye&locale=az");
    expect(res.status).toBe(200);
    expect(res.body.products).toHaveLength(1);
    expect(res.body.products[0].image).toBe("https://cdn.example/p1-a.jpg");
    expect(queryCalls.some((c) => c.table === "products")).toBe(false);
  });

  it("falls back to typo-tolerant active product and category search for 'hediye', 'hədiye' and 'qizl'", async () => {
    searchProductsMock.mockResolvedValue({ data: [], error: null });

    for (const q of ["hediye", "hədiye"]) {
      queryCalls = [];
      const res = await requestJson(`/api/search/suggest?q=${encodeURIComponent(q)}&locale=az`);
      expect(res.status).toBe(200);
      expect(res.body.products.map((p: any) => p.id)).toEqual(["p1"]);
      expect(res.body.categories.map((c: any) => c.id)).toEqual(["c1"]);
      const productQuery = queryCalls.find((c) => c.table === "products");
      expect(productQuery).toBeDefined();
      expect(productQuery!.filters).toContainEqual(["eq", "status", "active"]);
      expect(productQuery!.filters).toContainEqual(["gt", "price", 0]);
      expect(productQuery!.orderBy).toBe("id");
      expect(productQuery!.limit).toBe(1000);
    }

    const qizl = await requestJson("/api/search/suggest?q=qizl&locale=az");
    expect(qizl.status).toBe(200);
    expect(qizl.body.products.map((p: any) => p.id)).toEqual(["p2", "p1"]);
    expect(qizl.body.categories.map((c: any) => c.id)).toEqual(["c2"]);
  });

  it("returns empty arrays for unrelated gibberish", async () => {
    searchProductsMock.mockResolvedValue({ data: [], error: null });
    const res = await requestJson("/api/search/suggest?q=zxqwvbnm&locale=az");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ products: [], categories: [] });
  });

  it("returns empty arrays immediately for queries shorter than 2 chars", async () => {
    const res = await requestJson("/api/search/suggest?q=h&locale=az");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ products: [], categories: [] });
    expect(searchProductsMock).not.toHaveBeenCalled();
  });

  it("respects the limit query param clamped to 1..50", async () => {
    searchProductsMock.mockResolvedValue({ data: [], error: null });
    const res = await requestJson("/api/search/suggest?q=qizl&locale=az&limit=1");
    expect(res.status).toBe(200);
    expect(res.body.products).toHaveLength(1);
    expect(res.body.products[0].id).toBe("p2");
  });

  it("degrades gracefully without leaking DB errors if fallback fails", async () => {
    searchProductsMock.mockResolvedValue({ data: [], error: null });
    mockProductsResult = { data: null, error: { message: "secret db failure" } };
    const res = await requestJson("/api/search/suggest?q=hediye&locale=az");
    expect(res.status).toBe(200);
    expect(res.body.products).toEqual([]);
    expect(JSON.stringify(res.body)).not.toContain("secret db failure");
  });

  it("does not run fuzzy fallback when search_products RPC errors", async () => {
    searchProductsMock.mockResolvedValue({ data: null, error: { message: "rpc down" } });
    const res = await requestJson("/api/search/suggest?q=hediye&locale=az");
    expect(res.status).toBe(200);
    expect(res.body.products).toEqual([]);
    expect(queryCalls.some((c) => c.table === "products")).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain("rpc down");
  });
});
