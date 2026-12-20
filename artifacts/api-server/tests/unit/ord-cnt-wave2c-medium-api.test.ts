import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  createReservationSpy: vi.fn(),
  insertCouponSpy: vi.fn(),
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's old mock for the route: the coupon
// routes were requireAdmin, the others requireStaffOrAdmin (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => {
  const { requireAdmin } = await import("../../src/middlewares/requireAdmin");
  const { requireStaffOrAdmin } = await import("../../src/middlewares/requireStaffOrAdmin");
  return (await import("./helpers/team-mock")).teamMock(await importOriginal(), (req, res, next) =>
    (String((req as { route?: { path?: string } }).route?.path).startsWith("/admin/coupons") ? requireAdmin : requireStaffOrAdmin)(req, res, next));
});
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = { from: () => ({}) };
    req.user = { id: "staff-1" };
    next();
  },
  ownerOnly: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = {
      from: () => ({
        insert: (row: Record<string, unknown>) => {
          mocks.insertCouponSpy(row);
          return { select: () => ({ single: async () => ({ data: { id: "c-1" }, error: null }) }) };
        },
      }),
    };
    req.user = { id: "admin-1" };
    next();
  },
}));
vi.mock("../../src/lib/rpc", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("../../src/lib/rpc")),
  createReservation: mocks.createReservationSpy,
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));

import reservationsRouter from "../../src/routes/admin/reservations";
import couponsRouter from "../../src/routes/admin/coupons";

async function invoke(routerObj: unknown, method: string, path: string, body: Record<string, unknown> = {}) {
  const stack = (routerObj as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (e?: unknown) => void) => unknown }> } }> }).stack;
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method.toLowerCase()]);
  if (!layer?.route) throw new Error(`Missing route ${method} ${path}`);
  let status = 200;
  let resBody: unknown;
  const req = { headers: {}, query: {}, params: {}, body, route: layer.route };
  const res = { status(c: number) { status = c; return this; }, json(b: unknown) { resBody = b; return this; } };
  for (const h of layer.route.stack) {
    let nextCalled = false;
    await h.handle(req, res, (e?: unknown) => { if (e) throw e; nextCalled = true; });
    if (!nextCalled) break;
  }
  return { status, body: resBody as Record<string, unknown> };
}

beforeEach(() => vi.clearAllMocks());

describe("Wave 2C Medium ORD API fixes", () => {
  it("ORD-009: POST /admin/reservations delegates number generation to create_reservation RPC", async () => {
    mocks.createReservationSpy
      .mockResolvedValueOnce({ data: { id: "r1", reservation_number: "RES-A1B2C3D4", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { id: "r2", reservation_number: "RES-E5F60718", status: "active" }, error: null });
    const payload = { variant_id: "00000000-0000-4000-8000-000000000001", quantity: 1, customer_name: "Ali", customer_phone: "+994501112233", agreed_price: 50 };
    const r1 = await invoke(reservationsRouter, "POST", "/admin/reservations", payload);
    const r2 = await invoke(reservationsRouter, "POST", "/admin/reservations", payload);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    expect(r1.body.reservation_number).not.toBe(r2.body.reservation_number);
    expect("reservationNumber" in (mocks.createReservationSpy.mock.calls[0][1] as object)).toBe(false);
  });

  it.each(["2026-13-45", "not-a-date"])("answers 400, not a crash, for the impossible coupon expiry %s", async (expires_at) => {
    const res = await invoke(couponsRouter, "POST", "/admin/coupons", { code: "BAD", discount_type: "percentage", discount_value: 20, expires_at });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid expires_at date");
  });

  it("ORD-015: rejects >100% percentage coupons and saves date-only expires_at at 23:59:59.999+04:00", async () => {
    expect((await invoke(couponsRouter, "POST", "/admin/coupons", { code: "BAD", discount_type: "percentage", discount_value: 150 })).status).toBe(400);
    expect((await invoke(couponsRouter, "POST", "/admin/coupons", { code: "ZERO", discount_type: "fixed", discount_value: 0 })).status).toBe(400);
    const okApi = await invoke(couponsRouter, "POST", "/admin/coupons", { code: "NY26", discount_type: "percentage", discount_value: 20, expires_at: "2026-12-31" });
    expect(okApi.status).toBe(201);
    expect(new Date(String(mocks.insertCouponSpy.mock.calls[0][0].expires_at)).getTime()).toBeGreaterThan(new Date("2026-12-31T20:00:00+04:00").getTime());
  });
});
