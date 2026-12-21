import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { shortOnHandItems } from "../../src/lib/order-stock-errors";

// S4 WP1: PATCH /admin/orders/:id/status passes refused lines (AC 8) and answers a short courier assignment with
// the short items (AC 5). set_order_status is mocked; the database rules are proved in pgTAP (s4_orders*.test.sql).
const h = vi.hoisted(() => {
  const init = () => ({
    statusError: null as { code?: string; message?: string; details?: string } | null,
    calls: [] as unknown[][],
  });
  const state = init();
  return { state, reset: () => Object.assign(state, init()) };
});

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void): void => {
    req.user = { id: "owner-1" };
    req.admin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: { id: "o1", customer_phone: null, status: "delivered", delivery_fee_azn: 5, total_azn: 35 },
              error: null,
            }),
          }),
        }),
      }),
    };
    next();
  },
}));
// S10: the status route takes sellers too (requireStaffOrAdmin); this suite signs in as the owner.
vi.mock("../../src/middlewares/requireStaffOrAdmin", async (orig) => ({
  ...(await orig<typeof import("../../src/middlewares/requireStaffOrAdmin")>()),
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void): void => {
    req.user = { id: "owner-1" };
    req.userRole = "admin";
    req.admin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: { id: "o1", customer_phone: null, status: "delivered", delivery_fee_azn: 5, total_azn: 35 },
              error: null,
            }),
          }),
        }),
      }),
    };
    next();
  },
}));
vi.mock("../../src/lib/rpc", () => ({
  setOrderStatus: async (...args: unknown[]) => {
    h.state.calls.push(args.slice(1));
    if (h.state.statusError) return { data: null, error: h.state.statusError };
    return { data: { old_status: "shipped", new_status: "delivered", delivery_fee_azn: 5, total_azn: 35, restocked_count: 0 },
      error: null };
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("../../src/lib/notifications", () => ({ queueNotification: vi.fn(async () => undefined) }));

let server: Server;
let base: string;
beforeAll(async () => {
  const express = (await import("express")).default;
  const router = (await import("../../src/routes/admin/orders")).default;
  const app = express();
  app.use(express.json());
  app.use(router);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => h.reset());

const patch = (body: unknown) =>
  fetch(`${base}/admin/orders/o1/status`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const ITEM = "00000000-0000-4000-8000-0000000000aa";

describe("PATCH /admin/orders/:id/status, S4 stock steps", () => {
  it("passes refused lines with delivered", async () => {
    const res = await patch({ status: "delivered", refused_lines: [{ item_id: ITEM, quantity: 1 }] });
    expect(res.status).toBe(200);
    expect(h.state.calls).toEqual([["o1", "delivered", "owner-1", [{ item_id: ITEM, quantity: 1 }]]]);
  });

  it("passes no refused lines when none are sent", async () => {
    expect((await patch({ status: "delivered" })).status).toBe(200);
    expect(h.state.calls).toEqual([["o1", "delivered", "owner-1", undefined]]);
  });

  it("refuses refused lines without delivered, and fractions, before the database", async () => {
    expect((await patch({ status: "shipped", refused_lines: [{ item_id: ITEM, quantity: 1 }] })).status).toBe(400);
    expect((await patch({ status: "delivered", refused_lines: [{ item_id: ITEM, quantity: 1.5 }] })).status).toBe(400);
    expect(h.state.calls).toHaveLength(0);
  });

  it("answers ST070 with 409 short_on_hand and the short items", async () => {
    h.state.statusError = {
      code: "ST070",
      message: "Not enough on hand",
      details: '[{"sku": "S-1", "title": "Shirt", "needed": 2, "on_hand": 1, "variant_id": "v1"}]',
    };
    const res = await patch({ status: "ready_for_dispatch" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "short_on_hand",
      code: "ST070",
      items: [{ variant_id: "v1", sku: "S-1", title: "Shirt", on_hand: 1, needed: 2 }],
    });
  });

  it("answers ST071 with 400 invalid_refused_lines", async () => {
    h.state.statusError = { code: "ST071", message: "Refused lines must be tracked lines" };
    const res = await patch({ status: "delivered", refused_lines: [{ item_id: ITEM, quantity: 9 }] });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_refused_lines", code: "ST071" });
  });
});

describe("shortOnHandItems", () => {
  it("reads the ST070 detail and ignores anything else", () => {
    expect(shortOnHandItems(undefined)).toEqual([]);
    expect(shortOnHandItems("not json")).toEqual([]);
    expect(shortOnHandItems('{"a": 1}')).toEqual([]);
    expect(shortOnHandItems('[null, {"sku": "x"}, {"variant_id": "v2", "on_hand": 0, "needed": 3}]')).toEqual([
      { variant_id: "v2", sku: null, title: null, on_hand: 0, needed: 3 },
    ]);
  });
});
