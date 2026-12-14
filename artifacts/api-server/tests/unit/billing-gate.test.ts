import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";

// S15 pause gate (audit finding 2): Express matches routes without case, so the gate must too.
vi.mock("../../src/lib/store-scope", () => ({ storeIdOf: () => "store-1" }));
vi.mock("../../src/lib/platform/plan-io", () => ({
  loadPlanState: vi.fn(async () => ({ state: "paused", pause_reason: "trial_ended" })),
}));

const { adminSaleGate } = await import("../../src/middlewares/billingGate");

function run(method: string, path: string) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn() as unknown as NextFunction;
  const req = { method, path } as unknown as Request;
  return adminSaleGate(req, res as unknown as Response, next).then(() => ({ res, next }));
}

describe("adminSaleGate on a paused store", () => {
  it.each(["/admin/counter/sales", "/admin/Counter/Sales", "/ADMIN/RESERVATIONS/", "/admin/reservations", "/admin/orders/manual"])(
    "refuses POST %s",
    async (path) => {
      const { res, next } = await run("POST", path);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    },
  );

  it("lets reads and other writes through", async () => {
    expect((await run("GET", "/admin/counter/sales")).next).toHaveBeenCalled();
    expect((await run("POST", "/admin/products")).next).toHaveBeenCalled();
  });
});
