import { describe, it, expect, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";
import stocktakesRouter from "../../src/routes/admin/stocktakes";

describe("STK-014: GET /admin/stocktakes/:id counter_id scoping for staff", () => {
  it("scopes GET /admin/stocktakes/:id to caller counter_id when role is staff", async () => {
    type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }> } };
    const layer = (stocktakesRouter as unknown as { stack: Layer[] }).stack.find((l) => l.route?.path === "/admin/stocktakes/:id" && l.route.methods.get);
    let body: { lines: Array<{ id: string }> } | undefined;
    const filters: Array<[string, unknown]> = [];
    const db = {
      from(table: string) {
        const b = {
          select: () => b,
          eq: (c: string, v: unknown) => { filters.push([c, v]); return b; },
          in: () => b,
          order: () => b,
          maybeSingle: async () => ({ data: table === "stocktakes" ? { id: "st-1", status: "draft" } : null, error: null }),
          then: (resolve: (v: unknown) => void) => resolve({
            data: table === "stocktake_lines"
              ? [
                  { id: "l1", stocktake_id: "st-1", variant_id: "v1", counter_id: "u-staff", counted_quantity: 2, location_note: null, created_at: "", updated_at: "" },
                  { id: "l2", stocktake_id: "st-1", variant_id: "v1", counter_id: "u-other", counted_quantity: 7, location_note: null, created_at: "", updated_at: "" },
                ]
              : [],
            error: null,
          }),
        };
        return b;
      },
    };
    const res = { status: () => res, json: (p: typeof body) => { body = p; return res; } } as unknown as Response;
    await layer!.route!.stack.at(-1)!.handle({ params: { id: "st-1" }, query: {}, user: { id: "u-staff" }, userRole: "staff", admin: db } as unknown as Request, res, vi.fn());
    expect(filters).toContainEqual(["counter_id", "u-staff"]);
    expect(body?.lines.map((l) => l.id)).toEqual(["l1"]);
  });
});
