import { describe, it, expect, vi, beforeEach } from "vitest";
import productImagesRouter from "../../src/routes/product-images";
import { DEFAULT_STORE_ID } from "../helpers/store.js";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  storageRemove: vi.fn(async () => ({ error: null })),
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
vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({ storage: { from: () => ({ remove: mocks.storageRemove }) } }),
}));

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }> };
}

async function invokeDeleteImage(productId: string, imageId: string) {
  const stack = (productImagesRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === "/admin/products/:id/images/:imageId" && l.route.methods.delete);
  if (!layer?.route) throw new Error("DELETE image route not found");
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { method: "DELETE", params: { id: productId, imageId }, query: {}, body: {}, headers: {}, store: { id: DEFAULT_STORE_ID }, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; sent = true; return this; },
    send() { sent = true; return this; },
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

describe("CAT-001 / API-006: DELETE /admin/products/:id/images/:imageId checks re-index errors", () => {
  it("returns 500 when sort_order re-indexing fails instead of 204", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") return { select: () => ({ eq: () => ({ single: async () => ({ data: { id: "p-1" }, error: null }) }) }) };
        if (table === "product_images") {
          return {
            select: (cols: string) => {
              if (cols.includes("url")) return { eq: () => ({ eq: () => ({ single: async () => ({ data: { id: "img-1", url: "https://x/a.jpg", source: "paste", sort_order: 0 }, error: null }) }) }) };
              return { eq: () => ({ order: async () => ({ data: [{ id: "img-2" }], error: null }) }) };
            },
            delete: () => ({ eq: async () => ({ error: null }) }),
            update: () => ({ eq: async () => ({ error: { message: "sort_order write failed" } }) }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await invokeDeleteImage("p-1", "img-1");
    expect(res.status).toBe(500);
  });

  it("keeps storage object when another product row still references the same URL", async () => {
    const ownedUrl = `https://x.supabase.co/storage/v1/object/public/product-images/${DEFAULT_STORE_ID}/shared.webp`;
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") return { select: () => ({ eq: () => ({ single: async () => ({ data: { id: "p-1" }, error: null }) }) }) };
        if (table === "product_images") {
          return {
            select: (cols: string, opts?: { count?: string; head?: boolean }) => {
              if (opts?.head) return { eq: async () => ({ count: 1, error: null }) };
              if (cols.includes("url")) return { eq: () => ({ eq: () => ({ single: async () => ({ data: { id: "img-1", url: ownedUrl, source: "upload", sort_order: 0 }, error: null }) }) }) };
              return { eq: () => ({ order: async () => ({ data: [], error: null }) }) };
            },
            delete: () => ({ eq: async () => ({ error: null }) }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await invokeDeleteImage("p-1", "img-1");
    expect(res.status).toBe(204);
    expect(mocks.storageRemove).not.toHaveBeenCalled();
  });

  it("deletes owned storage object when ref count is 0 even if source defaulted to paste", async () => {
    const ownedUrl = `https://x.supabase.co/storage/v1/object/public/product-images/${DEFAULT_STORE_ID}/solo.webp`;
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") return { select: () => ({ eq: () => ({ single: async () => ({ data: { id: "p-1" }, error: null }) }) }) };
        if (table === "product_images") {
          return {
            select: (cols: string, opts?: { count?: string; head?: boolean }) => {
              if (opts?.head) return { eq: async () => ({ count: 0, error: null }) };
              if (cols.includes("url")) return { eq: () => ({ eq: () => ({ single: async () => ({ data: { id: "img-1", url: ownedUrl, source: "paste", sort_order: 0 }, error: null }) }) }) };
              return { eq: () => ({ order: async () => ({ data: [], error: null }) }) };
            },
            delete: () => ({ eq: async () => ({ error: null }) }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await invokeDeleteImage("p-1", "img-1");
    expect(res.status).toBe(204);
    await new Promise((r) => setTimeout(r, 10));
    expect(mocks.storageRemove).toHaveBeenCalledWith([`${DEFAULT_STORE_ID}/solo.webp`]);
  });
});
