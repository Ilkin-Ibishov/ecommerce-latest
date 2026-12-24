import { describe, it, expect, vi, beforeEach } from "vitest";
import productsRouter from "../../src/routes/admin/products";
import { writeAudit } from "../../src/lib/audit";

// #658: PATCH /admin/products/bulk-status hides, archives or restores each product on its own; the database's refusal
// for one product (a part of a gift box on sale) is reported in `failed` and the others still change.
const mocks = vi.hoisted(() => ({ mockAdmin: null as unknown }));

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

async function patchStatus(body: unknown) {
  const stack = (productsRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === "/admin/products/bulk-status" && l.route.methods.patch);
  if (!layer?.route) throw new Error("PATCH /admin/products/bulk-status not found");
  let status = 200;
  let out: unknown;
  let sent = false;
  const req = { method: "PATCH", params: {}, query: {}, body, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { out = p; sent = true; return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body: out as Record<string, unknown> };
}

function makeAdmin(rows: Array<{ id: string; status: string }>, refuse: Record<string, { code: string; message: string; details?: string }> = {}) {
  const updates: Array<{ id: string; status: string }> = [];
  return {
    updates,
    admin: {
      from: (table: string) => {
        if (table !== "products") throw new Error(`Unexpected table: ${table}`);
        return {
          select: () => ({
            in: async (_c: string, ids: string[]) => ({
              data: rows.filter((r) => ids.includes(r.id)).map((r) => ({ ...r, product_translations: [{ lang_code: "az", title: `T ${r.id}` }] })),
              error: null,
            }),
          }),
          update: (patch: { status: string }) => ({
            eq: async (_c: string, id: string) => {
              if (refuse[id]) return { error: refuse[id] };
              updates.push({ id, status: patch.status });
              return { error: null };
            },
          }),
        };
      },
    },
  };
}

describe("PATCH /admin/products/bulk-status (#658)", () => {
  beforeEach(() => vi.mocked(writeAudit).mockClear());

  it("archives each product and writes one log line per changed product", async () => {
    const m = makeAdmin([{ id: "a", status: "active" }, { id: "b", status: "hidden" }]);
    mocks.mockAdmin = m.admin;
    const res = await patchStatus({ ids: ["a", "b"], status: "archived" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, count: 2, updated: ["a", "b"], failed: [] });
    expect(m.updates).toEqual([{ id: "a", status: "archived" }, { id: "b", status: "archived" }]);
    expect(vi.mocked(writeAudit).mock.calls.map((c) => [c[0].action, c[0].entityId, (c[0].details as { label: string }).label]))
      .toEqual([["archive_product", "a", "T a"], ["archive_product", "b", "T b"]]);
  });

  it("reports a gift box part in failed with the boxes, and still changes the others (207)", async () => {
    const m = makeAdmin([{ id: "a", status: "active" }, { id: "b", status: "active" }], {
      a: { code: "ST217", message: "Product a is a part of a gift box on sale", details: "Bayram qutusu" },
    });
    mocks.mockAdmin = m.admin;
    const res = await patchStatus({ ids: ["a", "b"], status: "archived" });
    expect(res.status).toBe(207);
    expect(res.body.failed).toEqual([{ id: "a", error: "product_in_gift_box", detail: "Bayram qutusu" }]);
    expect(res.body.updated).toEqual(["b"]);
  });

  it("answers 409 when nothing changed, and leaves a product already in that status alone", async () => {
    const m = makeAdmin([{ id: "a", status: "hidden" }, { id: "c", status: "hidden" }], {
      a: { code: "ST152", message: "plan_limit_reached" },
    });
    mocks.mockAdmin = m.admin;
    const refused = await patchStatus({ ids: ["a"], status: "active" });
    expect(refused.status).toBe(409);
    expect(refused.body.failed).toEqual([{ id: "a", error: "plan_limit_reached", detail: null }]);

    const same = await patchStatus({ ids: ["c"], status: "hidden" });
    expect(same.status).toBe(200);
    expect(m.updates).toEqual([]);
    expect(writeAudit).not.toHaveBeenCalled();
  });

  it("refuses an unknown status before touching the database", async () => {
    mocks.mockAdmin = makeAdmin([]).admin;
    const res = await patchStatus({ ids: ["a"], status: "draft" });
    expect(res.status).toBe(400);
  });
});
