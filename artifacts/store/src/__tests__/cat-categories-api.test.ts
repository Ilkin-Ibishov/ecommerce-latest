import { describe, it, expect, vi, beforeEach } from "vitest";
import categoriesRouter from "../../../api-server/src/routes/admin/categories";

const mocks = vi.hoisted(() => ({ mockAdmin: null as unknown }));

vi.mock("../../../api-server/src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    next();
  },
}));

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }> };
}

async function invoke(method: string, path: string, opts: { params?: Record<string, string>; body?: unknown } = {}) {
  const stack = (categoriesRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method.toLowerCase()]);
  if (!layer?.route) throw new Error(`${method} ${path} not found`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { method, params: opts.params ?? {}, query: {}, body: opts.body ?? {}, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = { status(c: number) { status = c; return this; }, json(p: unknown) { body = p; sent = true; return this; } };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body };
}

beforeEach(() => vi.clearAllMocks());

describe("API-006 / API-007 (CAT): categories error checks and pre-validation", () => {
  it("PATCH /admin/categories/:id returns 404 when category is not found", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "categories") return { update: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }) };
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await invoke("PATCH", "/admin/categories/:id", {
      params: { id: "missing-cat" },
      body: { slug: "phones", translations: [{ lang_code: "az", title: "Telefon" }] },
    });
    expect(res.status).toBe(404);
  });

  it("PATCH /admin/categories/:id rejects invalid or duplicate lang_code with 400 before deleting translations", async () => {
    const deleted: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        deleted.push(table);
        throw new Error(`Must not touch ${table} on invalid translations`);
      },
    };
    const badLang = await invoke("PATCH", "/admin/categories/:id", {
      params: { id: "cat-1" },
      body: { slug: "phones", translations: [{ lang_code: "de", title: "Handy" }] },
    });
    expect(badLang.status).toBe(400);

    const dupLang = await invoke("PATCH", "/admin/categories/:id", {
      params: { id: "cat-1" },
      body: {
        slug: "phones",
        translations: [
          { lang_code: "az", title: "Telefon" },
          { lang_code: "az", title: "Mobil" },
        ],
      },
    });
    expect(dupLang.status).toBe(400);
    expect(deleted).toEqual([]);
  });

  it("POST /admin/categories cleans up orphan category when translations insert fails", async () => {
    const deletedIds: string[] = [];
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "categories") {
          return {
            insert: () => ({ select: () => ({ single: async () => ({ data: { id: "orphan-cat-1" }, error: null }) }) }),
            delete: () => ({ eq: async (_c: string, id: string) => { deletedIds.push(id); return { error: null }; } }),
          };
        }
        if (table === "category_translations") return { insert: async () => ({ error: { code: "23505", message: "dup lang_code" } }) };
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await invoke("POST", "/admin/categories", {
      body: { slug: "phones", translations: [{ lang_code: "az", title: "Telefon" }] },
    });
    expect(res.status).toBe(409);
    expect(deletedIds).toEqual(["orphan-cat-1"]);
  });

  it("DELETE /admin/categories/:id returns 409 on FK restriction and 404 when missing", async () => {
    mocks.mockAdmin = {
      from: () => ({ delete: () => ({ eq: () => ({ select: async () => ({ data: null, error: { code: "23503", message: "FK violation" } }) }) }) }),
    };
    const conflict = await invoke("DELETE", "/admin/categories/:id", { params: { id: "cat-in-use" } });
    expect(conflict.status).toBe(409);

    mocks.mockAdmin = {
      from: () => ({ delete: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }) }),
    };
    const notFound = await invoke("DELETE", "/admin/categories/:id", { params: { id: "cat-missing" } });
    expect(notFound.status).toBe(404);
  });
});
