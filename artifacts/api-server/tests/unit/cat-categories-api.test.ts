import { describe, it, expect, vi, beforeEach } from "vitest";
import categoriesRouter from "../../src/routes/admin/categories";

const mocks = vi.hoisted(() => ({ mockAdmin: null as unknown }));

// S12: category writes and review moderation are open to sellers, so any team member with the key reaches these routes.
// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's session mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("./helpers/session-stub")).session));
vi.mock("./helpers/session-stub", () => ({
  session: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    req.userRole = "admin";
    next();
  },
}));
vi.mock("../../src/middlewares/requireAdmin", () => ({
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
    const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
    mocks.mockAdmin = {
      rpc: async (fn: string, params: Record<string, unknown>) => {
        rpcCalls.push({ fn, params });
        return { data: null, error: { code: "ST016", message: "Category not found" } };
      },
      // The row read for the omitted image and parent finds it; the save then reports it gone (deleted meanwhile).
      from: (table: string) => {
        if (table !== "categories") throw new Error(`Unexpected direct table mutation: ${table}`);
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { icon_url: null, parent_id: null, category_translations: [] }, error: null }) }) }) };
      },
    };
    const res = await invoke("PATCH", "/admin/categories/:id", {
      params: { id: "33333333-3333-4333-8333-333333333333" },
      body: { slug: "phones", translations: [{ lang_code: "az", title: "Telefon" }] },
    });
    expect(res.status).toBe(404);
    expect(rpcCalls[0]?.fn).toBe("admin_save_category");
  });

  it("PATCH /admin/categories/:id with only the status keeps the image, parent and names", async () => {
    const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
    const current = {
      icon_url: "https://img.example/x.png",
      parent_id: "44444444-4444-4444-8444-444444444444",
      category_translations: [{ lang_code: "az", title: "Telefon" }],
    };
    mocks.mockAdmin = {
      rpc: async (fn: string, params: Record<string, unknown>) => {
        rpcCalls.push({ fn, params });
        return { data: "ok", error: null };
      },
      from: (table: string) => {
        if (table === "audit_log") return { insert: async () => ({ error: null }) };
        if (table !== "categories") throw new Error(`Unexpected table: ${table}`);
        return {
          select: () => ({
            eq: (_col: string, value: string) => ({
              // The parent lookup reads the parent row (a main category); the first read is the edited one.
              maybeSingle: async () => ({
                data: value === current.parent_id ? { id: value, parent_id: null } : current,
                error: null,
              }),
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        };
      },
    };
    const res = await invoke("PATCH", "/admin/categories/:id", {
      params: { id: "33333333-3333-4333-8333-333333333333" },
      body: { slug: "phones", is_active: false },
    });
    expect(res.status).toBe(200);
    expect(rpcCalls[0]?.params).toMatchObject({
      p_icon_url: current.icon_url,
      p_parent_id: current.parent_id,
      p_translations: current.category_translations,
      p_is_active: false,
    });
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

  it("POST /admin/categories delegates to atomic admin_save_category and surfaces rollback error without writing", async () => {
    const rpcCalls: string[] = [];
    mocks.mockAdmin = {
      rpc: async (fn: string) => {
        rpcCalls.push(fn);
        return { data: null, error: { code: "23505", message: "dup lang_code" } };
      },
      from: (table: string) => {
        throw new Error(`Unexpected non-atomic table access: ${table}`);
      },
    };
    const res = await invoke("POST", "/admin/categories", {
      body: { slug: "phones", translations: [{ lang_code: "az", title: "Telefon" }] },
    });
    expect(res.status).toBe(409);
    expect(rpcCalls).toEqual(["admin_save_category"]);
  });

  it("DELETE /admin/categories/:id moves products in one RPC: 409 without a target, 404 when missing (S12)", async () => {
    const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
    const rpcAnswer = (error: { code: string; message: string }) => ({
      rpc: async (fn: string, params: Record<string, unknown>) => {
        rpcCalls.push({ fn, params });
        return { data: null, error };
      },
      from: (table: string) => {
        throw new Error(`Unexpected direct table mutation: ${table}`);
      },
    });
    mocks.mockAdmin = rpcAnswer({ code: "ST203", message: "ST203: category has products" });
    const conflict = await invoke("DELETE", "/admin/categories/:id", { params: { id: "cat-in-use" } });
    expect(conflict.status).toBe(409);
    // #652: the route first reads the category's name for the log (audit_entity_label), then deletes.
    expect(rpcCalls.find((c) => c.fn === "admin_delete_category"))
      .toEqual({ fn: "admin_delete_category", params: { p_category_id: "cat-in-use", p_target_category_id: null } });

    mocks.mockAdmin = rpcAnswer({ code: "ST016", message: "ST016: category not found" });
    const notFound = await invoke("DELETE", "/admin/categories/:id", { params: { id: "cat-missing" } });
    expect(notFound.status).toBe(404);

    mocks.mockAdmin = rpcAnswer({ code: "ST201", message: "ST201: target is the category" });
    const self = await invoke("DELETE", "/admin/categories/:id", {
      params: { id: "33333333-3333-4333-8333-333333333333" },
      body: { move_to: "33333333-3333-4333-8333-333333333333" },
    });
    expect(self.status).toBe(400);

    const badTarget = await invoke("DELETE", "/admin/categories/:id", { params: { id: "cat-1" }, body: { move_to: "not-a-uuid" } });
    expect(badTarget.status).toBe(400);
  });
});
