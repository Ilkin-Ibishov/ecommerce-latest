import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Request, Response, NextFunction } from "express";
import { PERMISSIONS } from "@workspace/common";

/** #538 (rbac-v1.md §13.1, §14.3): GET /admin/me and the role editor flag. */
const h = vi.hoisted(() => ({
  session: { role: "staff" as "admin" | "staff", keys: ["stock.view", "counter.view"] as string[], storeRole: null as unknown },
}));

vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (req: Request, _res: Response, next: NextFunction) => {
    req.user = { id: "11111111-1111-4111-8111-111111111111" };
    req.storeId = "store-a";
    req.userRole = h.session.role;
    req.permissions = new Set(h.session.keys as never[]);
    req.storeRole = h.session.storeRole as Request["storeRole"];
    next();
  }));

import meRouter from "../../src/routes/admin/me";

type Layer = { route?: { path: string; stack: Array<{ handle: (req: unknown, res: unknown, next: (e?: unknown) => void) => unknown }> } };

async function getMe(): Promise<{ status: number; body: Record<string, unknown> }> {
  const layer = (meRouter as unknown as { stack: Layer[] }).stack.find((l) => l.route?.path === "/admin/me");
  if (!layer?.route) throw new Error("GET /admin/me missing");
  let status = 200;
  let body: Record<string, unknown> = {};
  const req = { headers: {}, query: {}, params: {} };
  const res = { status(c: number) { status = c; return this; }, json(b: Record<string, unknown>) { body = b; return this; } };
  for (const s of layer.route.stack) {
    let nextCalled = false;
    await s.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled) break;
  }
  return { status, body };
}

beforeEach(() => {
  h.session = { role: "staff", keys: ["stock.view", "counter.view"], storeRole: { id: "r1", name: "Kassir" } };
});

describe("GET /admin/me", () => {
  it("answers an employee's role, store role and own keys in catalog order", async () => {
    const res = await getMe();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      role: "staff",
      user_id: "11111111-1111-4111-8111-111111111111",
      store_role: { id: "r1", name: "Kassir" },
      permissions: ["stock.view", "counter.view"],
    });
  });

  it("gives the owner every key and no store role", async () => {
    h.session = { role: "admin", keys: [], storeRole: null };
    const res = await getMe();
    expect(res.body.permissions).toEqual([...PERMISSIONS]);
    expect(res.body.store_role).toBeNull();
  });
});
