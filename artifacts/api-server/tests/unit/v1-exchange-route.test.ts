import { describe, it, expect, vi, beforeEach } from "vitest";

// #349: POST /admin/returns/:id/exchange hands the sale number to the database, which decides; GET shows what the new
// sale must take while the till return waits.
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), audit: vi.fn() }));
// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = { rpc: mocks.rpc, from: vi.fn() };
    req.user = { id: "seller-1" };
    req.userRole = "staff";
    next();
  },
  ownerOnly: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.audit }));

import returnsRouter from "../../src/routes/admin/returns";

const RET = "00000000-0000-4000-8000-000000000349";
type Handle = (req: unknown, res: unknown, next: (e?: unknown) => void) => unknown;
async function call(method: "get" | "post", path: string, params: Record<string, string>, body?: unknown) {
  const stack = (returnsRouter as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handle }> } }> }).stack;
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`Missing ${method} ${path}`);
  let status = 200;
  let json: unknown;
  let sent = false;
  const req = { headers: {}, query: {}, params, body, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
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

describe("exchange of a waiting till return (#349)", () => {
  beforeEach(() => { mocks.rpc.mockReset(); mocks.audit.mockReset(); });

  it("refuses a body without a whole sale number and calls nothing", async () => {
    const r = await call("post", "/admin/returns/:id/exchange", { id: RET }, { sale_number: 1.5 });
    expect(r.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("hands the sale number to the database and answers with the posted return", async () => {
    mocks.rpc.mockResolvedValue({ data: { id: RET, status: "posted" }, error: null });
    const r = await call("post", "/admin/returns/:id/exchange", { id: RET }, { sale_number: 42 });
    expect(mocks.rpc).toHaveBeenCalledWith("post_return_by_exchange", { p_return: RET, p_sale_number: 42, p_actor: "seller-1" });
    expect(r.status).toBe(200);
    expect((r.json as { status: string }).status).toBe("posted");
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });

  it("passes on the database's refusal when money would go out", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "ST182", message: "Money would go out" } });
    const r = await call("post", "/admin/returns/:id/exchange", { id: RET }, { sale_number: 42 });
    expect(r.status).toBe(409);
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("shows what the new sale must take while the till return waits", async () => {
    mocks.rpc.mockImplementation(async (fn: string) => fn === "customer_return_json"
      ? { data: { id: RET, status: "needs_owner", source: "counter_sale", created_by: "seller-1" }, error: null }
      : { data: [{ method: "cash", amount: 10 }], error: null });
    const r = await call("get", "/admin/returns/:id", { id: RET });
    expect(r.status).toBe(200);
    expect((r.json as { exchange_needs: unknown }).exchange_needs).toEqual([{ method: "cash", amount: 10 }]);
  });
});
