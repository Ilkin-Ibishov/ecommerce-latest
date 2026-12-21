import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response, NextFunction } from "express";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
}));

// S12: category writes and review moderation are open to sellers, so these routes use requireStaffOrAdmin.
// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    req.userRole = "admin";
    next();
  },
  ownerOnly: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

import categoriesRouter from "../../src/routes/admin/categories";

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }>;
  };
}

async function invoke(method: "post" | "patch" | "delete", path: string, opts: { params?: Record<string, string>; body?: unknown } = {}) {
  const stack = (categoriesRouter as unknown as { stack: RouteLayer[] }).stack;
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`${method} ${path} missing`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = {
    method: method.toUpperCase(),
    params: opts.params ?? {},
    query: {},
    body: opts.body ?? {},
    headers: {},
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  } as unknown as Request;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; sent = true; return this; },
  } as unknown as Response;
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body };
}

const CAT_ID = "11111111-1111-4111-8111-111111111111";
const SUB_ID = "22222222-2222-4222-8222-222222222222";
// The current row a PATCH reads when the body leaves out the image, parent or names (S12 audit fix).
const CURRENT_ROW = { icon_url: null, parent_id: null, category_translations: [{ lang_code: "az", title: "Telefon" }] };
const currentRowQuery = () => ({
  select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: CURRENT_ROW, error: null }) }) }),
});

describe("CAT-012 API: category slug/parent_id validation and audit logging", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects invalid slug and self-parent or non-root parent_id with 400", async () => {
    const badSlug = await invoke("post", "/admin/categories", {
      body: { slug: "Invalid Slug!", translations: [{ lang_code: "az", title: "X" }] },
    });
    expect(badSlug.status).toBe(400);

    mocks.mockAdmin = { from: currentRowQuery };
    const selfParent = await invoke("patch", "/admin/categories/:id", {
      params: { id: CAT_ID },
      body: { slug: "phones", parent_id: CAT_ID },
    });
    expect(selfParent.status).toBe(400);

    mocks.mockAdmin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: SUB_ID, parent_id: CAT_ID }, error: null }),
          }),
        }),
      }),
    };
    const nestedParent = await invoke("post", "/admin/categories", {
      body: { slug: "grandchild", parent_id: SUB_ID, translations: [{ lang_code: "az", title: "X" }] },
    });
    expect(nestedParent.status).toBe(400);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("writes audit entries for create, update, and delete", async () => {
    mocks.mockAdmin = {
      rpc: vi.fn(async (fn: string) =>
        fn === "admin_delete_category"
          ? { data: { moved_products: 0, promoted_subcategories: 0 }, error: null }
          : { data: CAT_ID, error: null }),
      from: (table: string) => {
        if (table === "categories") return currentRowQuery();
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    expect((await invoke("post", "/admin/categories", {
      body: { slug: "phones", translations: [{ lang_code: "az", title: "Telefon" }] },
    })).status).toBe(201);

    expect((await invoke("patch", "/admin/categories/:id", {
      params: { id: CAT_ID },
      body: { slug: "smartphones", translations: [{ lang_code: "az", title: "Smartfon" }] },
    })).status).toBe(200);

    expect((await invoke("delete", "/admin/categories/:id", {
      params: { id: CAT_ID },
    })).status).toBe(200);

    const actions = mocks.writeAuditSpy.mock.calls.map((c) => (c[0] as { action: string }).action);
    expect(actions).toEqual(["create_category", "update_category", "delete_category"]);
  });
});
