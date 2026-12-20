import { describe, it, expect, vi } from "vitest";

// #335 / #341: the till refuses a line tagged with an old bundle before it reads anything.
const mocks = vi.hoisted(() => ({ adminFromSpy: vi.fn() }));
// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = { from: mocks.adminFromSpy, rpc: mocks.adminFromSpy };
    req.user = { id: "seller-1" };
    req.userRole = "staff";
    next();
  },
  ownerOnly: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import counterSalesRouter from "../../src/routes/admin/counter-sales";

type Handle = (req: unknown, res: unknown, next: (e?: unknown) => void) => unknown;
async function post(body: unknown) {
  const stack = (counterSalesRouter as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handle }> } }> }).stack;
  const layer = stack.find((l) => l.route?.path === "/admin/counter/sales" && l.route.methods.post);
  if (!layer?.route) throw new Error("Missing POST /admin/counter/sales");
  let status = 200;
  let json: unknown;
  let sent = false;
  const req = { headers: {}, query: {}, params: {}, body, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = {
    status(c: number) { status = c; return this; },
    json(b: unknown) { json = b; sent = true; return this; },
    setHeader() { return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled) break;
  }
  return { status, json };
}

describe("POST /admin/counter/sales and old bundles (#335, #341)", () => {
  it("refuses a line tagged with an old bundle and reads nothing", async () => {
    const r = await post({
      id: "00000000-0000-4000-8000-000000000335", sold_at: new Date().toISOString(), payment_method: "cash",
      displayed_total: 20,
      lines: [{ variant_id: "00000000-0000-4000-8000-000000000001", quantity: 1, charged_unit_price: 12,
        bundle_id: "00000000-0000-4000-8000-0000000000b1" }],
    });
    expect(r.status).toBe(400);
    expect((r.json as { error: string }).error).toBe("old_bundle");
    expect(mocks.adminFromSpy).not.toHaveBeenCalled();
  });
});
