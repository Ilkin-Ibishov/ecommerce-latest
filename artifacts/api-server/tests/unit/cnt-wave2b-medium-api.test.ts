import { describe, it, expect, vi, beforeEach } from "vitest";
import { withStoreEq } from "./helpers/store-scope-mock";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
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
vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../src/lib/supabase", () => ({ getAdminSupabase: () => mocks.mockAdmin }));

import adminBannersRouter from "../../src/routes/admin/banners";
import publicBannersRouter from "../../src/routes/banners";
import adminCommentsRouter from "../../src/routes/admin/comments";
import adminSettingsRouter from "../../src/routes/admin/settings";

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> };
}

async function invoke(router: unknown, method: string, routePath: string, opts: { params?: Record<string, string>; body?: Record<string, unknown> } = {}) {
  const layer = ((router as { stack?: RouteLayer[] }).stack ?? []).find((l) => l.route?.path === routePath && l.route.methods[method]);
  if (!layer?.route) throw new Error(`${method} ${routePath} not found`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { method: method.toUpperCase(), params: opts.params ?? {}, query: {}, body: opts.body ?? {}, headers: {}, store: { id: "00000000-0000-4000-8000-000000000001" }, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = {
    set() { return this; },
    vary() { return this; },
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; sent = true; return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let advanced = false;
    await h.handle(req, res, () => { advanced = true; });
    if (!advanced && !sent) break;
  }
  return { status, body: body as Record<string, unknown> };
}

beforeEach(() => vi.clearAllMocks());

describe("CNT-007 & CNT-013 API: write error status and banner cta_url guards", () => {
  it("API routes return 500/404 without writing audit rows on DB error or missing id", async () => {
    mocks.mockAdmin = {
      from: () => ({
        update: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }),
        delete: () => ({ eq: () => ({ select: async () => ({ data: null, error: { code: "XX000", message: "db down" } }) }) }),
        upsert: async () => ({ error: { code: "XX000", message: "db down" } }),
      }),
    };
    expect((await invoke(adminBannersRouter, "patch", "/admin/banners/:id", { params: { id: "b1" }, body: { title: "Sale" } })).status).toBe(404);
    expect((await invoke(adminCommentsRouter, "delete", "/admin/comments/:id", { params: { id: "c1" } })).status).toBe(500);
    expect((await invoke(adminSettingsRouter, "patch", "/admin/settings", { body: { brand_banner_enabled: "true" } })).status).toBe(500);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("rejects dangerous schemes and protocol-relative URLs on API and normalizes /products for storefront", async () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,hi", "vbscript:msgbox(1)", "//evil.example"]) {
      expect((await invoke(adminBannersRouter, "post", "/admin/banners", { body: { title: "Ad", cta_url: bad } })).status).toBe(400);
    }
    mocks.mockAdmin = {
      from: () => ({ select: () => ({ eq: () => withStoreEq({ order: async () => ({ data: [{ id: "1", title: "Promo", cta_url: "/products", sort_order: 1 }], error: null }) }) }) }),
    };
    const res = await invoke(publicBannersRouter, "get", "/banners");
    expect(res.status).toBe(200);
    expect((res.body as unknown as Array<{ cta_url: string }>)[0].cta_url).toBe("products");
  });

  it("drops an unsafe stored image_url on the public banner list (TR-2 AC-2.4)", async () => {
    const rows = [
      { id: "1", title: "A", image_url: "javascript:alert(1)", cta_url: null, sort_order: 1 },
      { id: "2", title: "B", image_url: "//evil.example/x.png", cta_url: null, sort_order: 2 },
      { id: "3", title: "C", image_url: "https://cdn.example/x.png", cta_url: null, sort_order: 3 },
      { id: "4", title: "D", image_url: "/banners/x.png", cta_url: null, sort_order: 4 },
    ];
    mocks.mockAdmin = {
      from: () => ({ select: () => ({ eq: () => withStoreEq({ order: async () => ({ data: rows, error: null }) }) }) }),
    };
    const res = await invoke(publicBannersRouter, "get", "/banners");
    expect(res.status).toBe(200);
    expect((res.body as unknown as Array<{ image_url: string | null }>).map((b) => b.image_url)).toEqual([
      null, null, "https://cdn.example/x.png", "/banners/x.png",
    ]);
  });
});
