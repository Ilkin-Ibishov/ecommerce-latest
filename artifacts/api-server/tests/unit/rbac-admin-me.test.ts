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
import { roleEditorEnabled } from "../../src/lib/rbac-flags";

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

const saved = process.env.RBAC_ROLE_EDITOR;
beforeEach(() => {
  h.session = { role: "staff", keys: ["stock.view", "counter.view"], storeRole: { id: "r1", name: "Kassir" } };
  delete process.env.RBAC_ROLE_EDITOR;
});
afterEach(() => {
  if (saved === undefined) delete process.env.RBAC_ROLE_EDITOR;
  else process.env.RBAC_ROLE_EDITOR = saved;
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
      features: { role_editor: false },
    });
  });

  it("gives the owner every key and no store role", async () => {
    h.session = { role: "admin", keys: [], storeRole: null };
    const res = await getMe();
    expect(res.body.permissions).toEqual([...PERMISSIONS]);
    expect(res.body.store_role).toBeNull();
  });

  it("reports the role editor flag for the caller's store", async () => {
    process.env.RBAC_ROLE_EDITOR = "all";
    expect((await getMe()).body.features).toEqual({ role_editor: true });
    process.env.RBAC_ROLE_EDITOR = "store-b, store-a";
    expect((await getMe()).body.features).toEqual({ role_editor: true });
    process.env.RBAC_ROLE_EDITOR = "store-b";
    expect((await getMe()).body.features).toEqual({ role_editor: false });
  });
});

describe("roleEditorEnabled (RBAC_ROLE_EDITOR, §14.3)", () => {
  it("is off by default, for off and for an empty value", () => {
    expect(roleEditorEnabled("s1", "")).toBe(false);
    expect(roleEditorEnabled("s1", "off")).toBe(false);
    expect(roleEditorEnabled("s1", " OFF ")).toBe(false);
  });

  it("is on for all stores, or for the listed store ids only", () => {
    expect(roleEditorEnabled("s1", "all")).toBe(true);
    expect(roleEditorEnabled("S1", "s1,s2")).toBe(true);
    expect(roleEditorEnabled("s3", "s1, s2")).toBe(false);
    expect(roleEditorEnabled(undefined, "s1")).toBe(false);
  });
});
