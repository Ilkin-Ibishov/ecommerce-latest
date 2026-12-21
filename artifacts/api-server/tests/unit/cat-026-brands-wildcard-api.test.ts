import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response, NextFunction } from "express";

const mocks = vi.hoisted(() => ({
  ilikeCalls: [] as Array<[string, string]>,
  writeAuditSpy: vi.fn(),
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.user = { id: "admin-1" };
    req.admin = {
      from: (table: string) => {
        if (table !== "brand_entries") throw new Error(`Unexpected table ${table}`);
        return {
          select: () => ({
            ilike: (col: string, pat: string) => {
              mocks.ilikeCalls.push([col, pat]);
              return { limit: async () => ({ data: [], error: null }) };
            },
            order: () => ({
              limit: async () => ({ data: [{ sort_order: 0 }], error: null }),
            }),
          }),
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { id: "b-new" }, error: null }),
            }),
          }),
        };
      },
    };
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

import brandsRouter from "../../src/routes/admin/brands-management";

beforeEach(() => vi.clearAllMocks());

describe("CAT-026 API: brand duplicate check wildcard escaping", () => {
  it("escapes _ and % wildcards in brand duplicate name ilike query", async () => {
    type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }> } };
    const layer = (brandsRouter as unknown as { stack: Layer[] }).stack.find((l) => l.route?.path === "/admin/brands" && l.route.methods.post)!;
    let status = 200;
    let sent = false;
    const req = { method: "POST", params: {}, query: {}, body: { name: "A_B%C", logo_url: "https://cdn.example.com/a.svg" }, headers: {} } as unknown as Request;
    const res = { status(c: number) { status = c; return this; }, json() { sent = true; return this; } } as unknown as Response;
    for (const h of layer.route!.stack) {
      if (sent) break;
      let next = false;
      await h.handle(req, res, () => { next = true; });
      if (!next && !sent) break;
    }

    expect(status).toBe(201);
    expect(mocks.ilikeCalls).toContainEqual(["name", "A\\_B\\%C"]);
  });
});
