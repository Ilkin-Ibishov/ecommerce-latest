import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Permission } from "@workspace/common";
import { bakuDate } from "../../src/lib/staff-invite";
import { call, startApp } from "./helpers/rbac-app";

// #506, #508: the store's closed days and hours (owner only), and the days the shop shows for a method.
const h = vi.hoisted(() => {
  const init = () => ({
    role: "admin" as "admin" | "staff",
    keys: [] as string[],
    writes: [] as Array<{ table: string; op: string; row?: unknown; eq: Record<string, unknown> }>,
    writeError: null as { code: string; message: string } | null,
    found: true,
    affected: 2,
    rpc: {} as Record<string, unknown>,
    rpcCalls: [] as Array<{ fn: string; args: unknown }>,
    methods: [] as Array<Record<string, unknown>>,
  });
  const state = init();
  const audit = vi.fn();
  return { state, audit, reset: () => { Object.assign(state, init()); audit.mockReset(); } };
});
const SLOT = "11111111-1111-4111-8111-111111111111";
const METHOD = "22222222-2222-4222-8222-222222222222";

function query(table: string) {
  const eq: Record<string, unknown> = {};
  let op = "select";
  const rows: Record<string, unknown[]> = {
    delivery_closed_days: [{ day: "2027-01-01", note: "Yeni il" }],
    delivery_slots: [{ id: SLOT, is_pickup: false, start_time: "10:00:00", end_time: "14:00:00", capacity: 5 }],
    delivery_methods: h.state.methods,
  };
  const c: Record<string, unknown> = {
    select: () => c, order: () => c, gte: () => c, not: () => c,
    eq: (k: string, v: unknown) => { eq[k] = v; return c; },
    insert: (row: unknown) => { op = "insert"; h.state.writes.push({ table, op, row, eq }); return c; },
    update: (row: unknown) => { op = "update"; h.state.writes.push({ table, op, row, eq }); return c; },
    delete: () => { op = "delete"; h.state.writes.push({ table, op, eq }); return c; },
    then: (ok: (v: unknown) => void) => {
      if (op !== "select") ok({ data: h.state.found ? [{ id: SLOT, day: eq.day }] : [], error: h.state.writeError });
      else if (table === "orders") ok({ data: null, count: h.state.affected, error: null });
      else ok({ data: rows[table], error: null });
    },
  };
  return c;
}
const db = {
  from: query,
  rpc: async (fn: string, args: unknown) => { h.state.rpcCalls.push({ fn, args }); return { data: h.state.rpc[fn] ?? [], error: null }; },
};

vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("./helpers/session-stub")).session));
vi.mock("./helpers/session-stub", () => ({
  session: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    Object.assign(req, { user: { id: "owner-1" }, userRole: h.state.role, permissions: new Set(h.state.keys as Permission[]), admin: db });
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: h.audit }));
vi.mock("../../src/lib/store-db", () => ({ storeDb: () => db }));
vi.mock("../../src/middlewares/platformStatus", () => ({ platformStatus: () => (_q: unknown, _s: unknown, next: () => void) => next() }));

let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => {
  app = await startApp([(await import("../../src/routes/admin/delivery-schedule")).default, (await import("../../src/routes/delivery")).default]);
});
afterAll(() => app.close());
beforeEach(() => h.reset());

const BASE = "/admin/delivery-schedule";
const schedule = {
  closed_days: [{ day: "2027-01-01", note: "Yeni il" }],
  slots: [{ id: SLOT, is_pickup: false, start: "10:00", end: "14:00", capacity: 5 }],
};

describe("the owner's delivery schedule", () => {
  it("answers the closed days and hours, and only to the owner", async () => {
    expect(await call(app.base, "GET", BASE)).toEqual({ status: 200, body: schedule });
    Object.assign(h.state, { role: "staff", keys: ["orders.view", "orders.manage", "storefront.manage"] });
    expect((await call(app.base, "GET", BASE)).status).toBe(403);
    expect((await call(app.base, "POST", `${BASE}/slots`, { is_pickup: false, start: "10:00", end: "12:00" })).status).toBe(403);
    expect(h.state.writes).toHaveLength(0);
  });

  it("closes a day and says how many open orders chose it (E-03)", async () => {
    const today = bakuDate(new Date());
    const r = await call(app.base, "POST", `${BASE}/closed-days`, { day: today, note: "  Bayram " });
    expect(r).toEqual({ status: 200, body: { ...schedule, affected_orders: 2 } });
    expect(h.state.writes[0]).toMatchObject({ table: "delivery_closed_days", op: "insert", row: { day: today, note: "Bayram" } });
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "add_delivery_closed_day" }));
  });

  it("closing a closed day again changes nothing and is no error", async () => {
    h.state.writeError = { code: "23505", message: "duplicate" };
    expect((await call(app.base, "POST", `${BASE}/closed-days`, { day: "2099-01-01" })).status).toBe(200);
    expect(h.audit).not.toHaveBeenCalled();
  });

  it("refuses a past, impossible or missing day", async () => {
    for (const body of [{ day: "2020-01-01" }, { day: "2099-02-31" }, { day: "sabah" }, {}]) {
      expect(await call(app.base, "POST", `${BASE}/closed-days`, body)).toMatchObject({ status: 400, body: { error: "invalid_closed_day" } });
    }
    expect((await call(app.base, "DELETE", `${BASE}/closed-days/sabah`)).status).toBe(400);
    expect(h.state.writes).toHaveLength(0);
  });

  it("opens a day again", async () => {
    expect((await call(app.base, "DELETE", `${BASE}/closed-days/2027-01-01`)).status).toBe(200);
    expect(h.state.writes[0]).toMatchObject({ op: "delete", eq: { day: "2027-01-01" } });
  });

  it("adds, changes and deletes hours; an empty limit means no limit", async () => {
    await call(app.base, "POST", `${BASE}/slots`, { is_pickup: true, start: "10:00", end: "14:00" });
    await call(app.base, "PATCH", `${BASE}/slots/${SLOT}`, { start: "11:00", end: "15:00", capacity: 3 });
    await call(app.base, "DELETE", `${BASE}/slots/${SLOT}`);
    expect(h.state.writes.map((w) => [w.op, w.row])).toEqual([
      ["insert", { is_pickup: true, start_time: "10:00", end_time: "14:00", capacity: null }],
      ["update", { start_time: "11:00", end_time: "15:00", capacity: 3 }],
      ["delete", undefined],
    ]);
    expect(h.audit).toHaveBeenCalledTimes(3);
  });

  it("refuses bad hours, a repeated slot and an unknown one", async () => {
    const add = (body: unknown) => call(app.base, "POST", `${BASE}/slots`, body);
    expect((await add({ is_pickup: true, start: "25:00", end: "26:00" })).status).toBe(400);
    expect((await add({ is_pickup: true, start: "10:00", end: "12:00", capacity: 0 })).status).toBe(400);
    expect(h.state.writes).toHaveLength(0);
    h.state.writeError = { code: "23514", message: "check" };
    expect(await add({ is_pickup: true, start: "12:00", end: "10:00" })).toMatchObject({ status: 400, body: { error: "invalid_delivery_slot" } });
    h.state.writeError = { code: "23505", message: "duplicate" };
    expect(await add({ is_pickup: true, start: "10:00", end: "12:00" })).toMatchObject({ status: 409, body: { error: "delivery_slot_exists" } });
    Object.assign(h.state, { writeError: null, found: false });
    expect((await call(app.base, "DELETE", `${BASE}/slots/${SLOT}`)).status).toBe(404);
    expect((await call(app.base, "PATCH", `${BASE}/slots/x`, { start: "10:00", end: "12:00" })).status).toBe(400);
  });
});

describe("what the shop shows", () => {
  it("adds the promised dates to each method", async () => {
    h.state.methods = [METHOD, SLOT].map((id) => ({ id, name: id, price: "5", free_over: null, reach_all: true, is_active: true, delivery_method_cities: [] }));
    h.state.rpc.delivery_method_windows = [{ method_id: METHOD, promised_from: "2026-12-23", promised_to: "2026-12-24" }];
    const { body } = await call(app.base, "GET", "/delivery-methods");
    expect(body.methods).toMatchObject([
      { id: METHOD, promised_from: "2026-12-23", promised_to: "2026-12-24" }, { id: SLOT, promised_from: null, promised_to: null },
    ]);
  });

  it("lists a method's days as the database gives them, and refuses a bad id", async () => {
    const slots = [{ id: SLOT, start: "10:00", end: "14:00", full: true }];
    h.state.rpc.delivery_day_options = [{ day: "2026-12-23", slots }, { day: "2026-12-24", slots: null }];
    expect(await call(app.base, "GET", `/delivery-methods/${METHOD}/days`))
      .toEqual({ status: 200, body: { days: [{ date: "2026-12-23", slots }, { date: "2026-12-24", slots: null }] } });
    expect(h.state.rpcCalls).toEqual([{ fn: "delivery_day_options", args: { p_method: METHOD } }]);
    expect((await call(app.base, "GET", "/delivery-methods/x/days")).status).toBe(400);
  });
});
