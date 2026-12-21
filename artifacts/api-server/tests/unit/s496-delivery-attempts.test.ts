import { describe, it, expect, vi, beforeEach } from "vitest";
import { mapDbError } from "../../src/lib/db-error";
import { STORE_SCOPED_TABLES_AFTER_T1 } from "../../src/lib/store-scope";

// #496: failed delivery attempts. The database checks who records, the reason, the next day, the limit and the step;
// these keep the routes' arguments, answers, audit and the owner's WhatsApp message in line with it.

const mocks = vi.hoisted(() => ({
  rpcSpy: vi.fn(),
  writeAuditSpy: vi.fn(),
  queueNotificationSpy: vi.fn(),
  role: { value: "staff" as string },
  tables: {} as Record<string, { data: unknown; error: unknown }>,
}));

function chain(table: string) {
  const result = () => mocks.tables[table] ?? { data: null, error: null };
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "not", "order", "limit"]) c[m] = () => c;
  c.maybeSingle = async () => result();
  c.then = (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok);
  return c;
}

const db = { rpc: (...a: unknown[]) => mocks.rpcSpy(...a), from: (t: string) => chain(t), storeId: "store-1" };

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.user = { id: "seller-1" };
    req.admin = db;
    req.userRole = mocks.role.value;
    next();
  },
  ownerOnly: (req: Record<string, unknown>, res: { status: (c: number) => { json: (b: unknown) => void } }, next: () => void) => {
    if (req.userRole !== "admin") { res.status(403).json({ error: "Forbidden: owner only" }); return; }
    next();
  },
}));
vi.mock("../../src/middlewares/requireCourier", () => ({
  requireCourier: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.user = { id: "courier-1" };
    req.admin = db;
    next();
  },
}));
vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../src/lib/notifications", () => ({ queueNotification: mocks.queueNotificationSpy }));

import attemptsRouter from "../../src/routes/admin/order-attempts";
import courierRouter from "../../src/routes/courier";

type Layer = {
  route?: { path: string | string[]; methods: Record<string, boolean>; stack: Array<{ handle: (...a: unknown[]) => unknown }> };
};

async function call(router: unknown, method: string, path: string, params: Record<string, string>, body: unknown) {
  const layer = (router as { stack: Layer[] }).stack.find((l) => {
    const p = l.route?.path;
    return (Array.isArray(p) ? p.includes(path) : p === path) && l.route?.methods[method];
  });
  if (!layer?.route) throw new Error(`Route not found: ${method} ${path}`);
  let status = 200;
  let json: unknown;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { json = p; return this; },
  };
  const req = { headers: {}, params, query: {}, body, log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } };
  for (const h of layer.route.stack) {
    let advanced = false;
    await h.handle(req, res, (err?: unknown) => { if (err) throw err; advanced = true; });
    if (!advanced) break;
  }
  return { status, json: json as Record<string, unknown> };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role.value = "staff";
  mocks.tables = {};
  mocks.queueNotificationSpy.mockResolvedValue(undefined);
});

describe("#496 record a failed attempt", () => {
  it("sends only what was filled in and tells the owner by WhatsApp", async () => {
    mocks.tables.users = { data: { phone: "+994501112233" }, error: null };
    mocks.rpcSpy.mockResolvedValueOnce({ data: { attempt_no: 2, max_attempts: 3 }, error: null });
    const r = await call(attemptsRouter, "post", "/admin/orders/:id/attempts", { id: "o1" }, { reason: "not_home" });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ attempt_no: 2, max_attempts: 3 });
    expect(mocks.rpcSpy).toHaveBeenCalledWith("record_delivery_attempt", { p_order: "o1", p_reason: "not_home", p_actor: "seller-1" });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "record_delivery_attempt" }));
    expect(mocks.queueNotificationSpy).toHaveBeenCalledWith(expect.objectContaining({
      type: "owner_delivery_failed", recipient: "+994501112233", payload: expect.objectContaining({ attempt_no: 2, reason: "not_home" }),
    }));
  });

  it("passes the note and the next day, and stays quiet when the owner turned the message off", async () => {
    mocks.tables.store_settings = { data: { value: "false" }, error: null };
    mocks.tables.users = { data: { phone: "+994501112233" }, error: null };
    mocks.rpcSpy.mockResolvedValueOnce({ data: { attempt_no: 1, max_attempts: 3 }, error: null });
    await call(attemptsRouter, "post", "/admin/orders/:id/attempts", { id: "o1" },
      { reason: "other", note: "Gate locked", next_delivery_date: "2026-12-24" });
    expect(mocks.rpcSpy).toHaveBeenCalledWith("record_delivery_attempt", {
      p_order: "o1", p_reason: "other", p_actor: "seller-1", p_note: "Gate locked", p_next_date: "2026-12-24",
    });
    expect(mocks.queueNotificationSpy).not.toHaveBeenCalled();
  });

  it("refuses an unknown reason or a date in another shape before the database", async () => {
    expect((await call(attemptsRouter, "post", "/admin/orders/:id/attempts", { id: "o1" }, { reason: "lazy" })).status).toBe(400);
    expect((await call(attemptsRouter, "post", "/admin/orders/:id/attempts", { id: "o1" },
      { reason: "no_answer", next_delivery_date: "24.12.2026" })).status).toBe(400);
    expect(mocks.rpcSpy).not.toHaveBeenCalled();
  });

  it("lets the courier record one on their own order, as the courier", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: { attempt_no: 1, max_attempts: 3 }, error: null });
    const r = await call(courierRouter, "post", "/courier/orders/:id/attempts", { id: "o1" }, { reason: "no_answer" });
    expect(r.status).toBe(200);
    expect(mocks.rpcSpy).toHaveBeenCalledWith("record_delivery_attempt", { p_order: "o1", p_reason: "no_answer", p_actor: "courier-1" });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ details: expect.objectContaining({ by: "courier" }) }));
  });

  it("answers the database's refusals with their own words", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "DL034", message: "not on its way" } });
    const r = await call(attemptsRouter, "post", "/admin/orders/:id/attempts", { id: "o1" }, { reason: "not_home" });
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("wrong_step");
    expect(mapDbError({ code: "DL032", message: "" }).body.error).toBe("use_attempt_actions");
    expect(mapDbError({ code: "DL033", message: "" }).status).toBe(403);
    expect(mapDbError({ code: "DL035", message: "" }).body.error).toBe("invalid_attempt");
    expect(mapDbError({ code: "DL036", message: "" }).body.error).toBe("next_date_out_of_range");
  });
});

describe("#496 review fixes", () => {
  it("reads the two new tables through the store-scoped handle", () => {
    expect(STORE_SCOPED_TABLES_AFTER_T1).toEqual(expect.arrayContaining(["order_delivery_attempts", "order_failed_cancels"]));
  });

  it("answers a date that does not exist with 400, not a server error", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "22008", message: "date/time field value out of range" } });
    const r = await call(attemptsRouter, "post", "/admin/orders/:id/redeliver", { id: "o1" }, { next_delivery_date: "2026-02-31" });
    expect(r.status).toBe(400);
    expect(r.json.error).toBe("next_date_out_of_range");
    expect(mapDbError({ code: "DL038", message: "" }).body.error).toBe("transfer_locked_by_cancel");
  });
});

describe("#496 after a failed attempt", () => {
  it("sends a failed order out again, with the next day when given", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: [{ old_status: "delivery_failed", new_status: "ready_for_dispatch" }], error: null });
    const r = await call(attemptsRouter, "post", "/admin/orders/:id/redeliver", { id: "o1" }, { next_delivery_date: "2026-12-22" });
    expect(r.status).toBe(200);
    expect(mocks.rpcSpy).toHaveBeenCalledWith("redeliver_order", { p_order: "o1", p_actor: "seller-1", p_next_date: "2026-12-22" });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "redeliver_order" }));
  });

  it("keeps the cancel with who caused it for the owner", async () => {
    const r = await call(attemptsRouter, "post", "/admin/orders/:id/failed-cancel", { id: "o1" }, { fault: "customer" });
    expect(r.status).toBe(403);
    expect(mocks.rpcSpy).not.toHaveBeenCalled();
  });

  it("returns what goes back to the customer when the owner cancels", async () => {
    mocks.role.value = "admin";
    mocks.rpcSpy.mockResolvedValueOnce({ data: { fault: "customer", paid_by_transfer: 50, kept_fee: 5, refund_due: 45 }, error: null });
    const r = await call(attemptsRouter, "post", "/admin/orders/:id/failed-cancel", { id: "o1" }, { fault: "customer", reason: "Twice not home" });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ fault: "customer", paid_by_transfer: 50, kept_fee: 5, refund_due: 45 });
    expect(mocks.rpcSpy).toHaveBeenCalledWith("cancel_failed_delivery", {
      p_order: "o1", p_fault: "customer", p_actor: "seller-1", p_reason: "Twice not home",
    });
  });

  it("lists the attempts and shows the refund amounts to the owner only", async () => {
    mocks.tables.order_delivery_attempts = { data: [{ attempt_no: 1, reason: "not_home" }], error: null };
    mocks.tables.order_failed_cancels = { data: { fault: "shop", paid_by_transfer: "20.00", kept_fee: "0.00", refund_due: "20.00", reason: null, created_at: "t" }, error: null };
    mocks.rpcSpy.mockResolvedValue({ data: 2, error: null });
    const seller = await call(attemptsRouter, "get", "/admin/orders/:id/attempts", { id: "o1" }, undefined);
    expect(seller.json).toEqual({ max_attempts: 2, attempts: [{ attempt_no: 1, reason: "not_home" }], failed_cancel: { fault: "shop", created_at: "t" } });
    mocks.role.value = "admin";
    const owner = await call(attemptsRouter, "get", "/admin/orders/:id/attempts", { id: "o1" }, undefined);
    expect(owner.json.failed_cancel).toEqual(expect.objectContaining({ refund_due: 20, kept_fee: 0, paid_by_transfer: 20 }));
    expect(mocks.rpcSpy).toHaveBeenCalledWith("delivery_max_attempts", { p_store_id: "store-1" });
  });
});
