import { describe, it, expect, vi, beforeEach } from "vitest";
import productImagesRouter from "../../src/routes/product-images";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  reportRequestErrorSpy: vi.fn(),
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
vi.mock("../../src/lib/observability", () => ({
  reportRequestError: mocks.reportRequestErrorSpy,
}));

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }> };
}

async function invokeGetImages(productId: string) {
  const stack = (productImagesRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === "/admin/products/:id/images" && l.route.methods.get);
  if (!layer?.route) throw new Error("GET images route not found");
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { id: "req-1", method: "GET", params: { id: productId }, query: {}, body: {}, headers: {}, storeId: "store-1", log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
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
  return { status, body };
}

beforeEach(() => vi.clearAllMocks());

describe("GET /admin/products/:id/images", () => {
  it("selects only existing product_images columns (no created_at) and returns images", async () => {
    let selectedCols = "";
    const row = { id: "img-1", product_id: "p-1", url: "https://x/a.jpg", alt_text: null, sort_order: 0, source: "paste" };
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") return { select: () => ({ eq: () => ({ single: async () => ({ data: { id: "p-1" }, error: null }) }) }) };
        if (table === "product_images") {
          return {
            select: (cols: string) => {
              selectedCols = cols;
              return { eq: () => ({ order: async () => ({ data: [row], error: null }) }) };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const res = await invokeGetImages("p-1");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ images: [row] });
    expect(selectedCols).not.toContain("created_at");
  });

  it("reports DB errors to Sentry via reportRequestError and returns 500", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") return { select: () => ({ eq: () => ({ single: async () => ({ data: { id: "p-1" }, error: null }) }) }) };
        if (table === "product_images") {
          return {
            select: () => ({ eq: () => ({ order: async () => ({ data: null, error: { message: "db error" } }) }) }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const res = await invokeGetImages("p-1");
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Failed to fetch images" });
    expect(mocks.reportRequestErrorSpy).toHaveBeenCalledTimes(1);
  });
});
