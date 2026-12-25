import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { readJson } from "../helpers/http.js";

const h = vi.hoisted(() => {
  const rows = [
    {
      id: "coupon-1",
      code: "WELCOME10",
      description: "Welcome 10%",
      discount_type: "percentage",
      discount_value: 10,
      min_order_amount: null,
      max_uses: null,
      used_count: 3,
      is_active: true,
      expires_at: null,
      created_at: "2024-02-01T00:00:00.000Z",
    },
    {
      id: "coupon-2",
      code: "FLAT20",
      description: "20 AZN off",
      discount_type: "fixed",
      discount_value: 20,
      min_order_amount: 100,
      max_uses: 50,
      used_count: 0,
      is_active: true,
      expires_at: null,
      created_at: "2024-01-15T00:00:00.000Z",
    },
  ];

  const state: {
    isAdmin: boolean;
    fromArg: string | null;
    selectArg: string | null;
    orderCol: string | null;
    orderOpts: unknown;
  } = {
    isAdmin: true,
    fromArg: null,
    selectArg: null,
    orderCol: null,
    orderOpts: undefined,
  };

  function reset() {
    state.isAdmin = true;
    state.fromArg = null;
    state.selectArg = null;
    state.orderCol = null;
    state.orderOpts = undefined;
  }

  return { state, reset, rows };
});

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (
    req: { admin?: unknown; user?: unknown },
    res: { status: (c: number) => { json: (b: unknown) => void } },
    next: () => void,
  ): void => {
    if (!h.state.isAdmin) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    req.user = { id: "admin-user" };
    req.admin = {
      from(table: string) {
        h.state.fromArg = table;
        return {
          select(cols: string) {
            h.state.selectArg = cols;
            const chain = {
              order(col: string, opts: unknown) {
                if (h.state.orderCol === null) {
                  h.state.orderCol = col;
                  h.state.orderOpts = opts;
                }
                return chain;
              },
              range() {
                return Promise.resolve({ data: h.rows, count: h.rows.length, error: null });
              },
            };
            return chain;
          },
        };
      },
    };
    next();
  },
}));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const express = (await import("express")).default;
  const couponsRouter = (await import("../../src/routes/admin/coupons")).default;

  const app = express();
  app.use(express.json());
  app.use(couponsRouter);

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => h.reset());

describe("GET /admin/coupons request shaping", () => {
  it("admin -> 200 with paginated coupon rows ordered by created_at desc", async () => {
    h.state.isAdmin = true;

    const res = await fetch(`${baseUrl}/admin/coupons`, { method: "GET" });
    expect(res.status).toBe(200);
    const body = await readJson<{ items: Array<{ code: string }>; total: number }>(res);
    expect(body.total).toBe(h.rows.length);
    expect(body.items).toHaveLength(h.rows.length);
    expect(body.items.map((c) => c.code)).toEqual(["WELCOME10", "FLAT20"]);
    expect(h.state.fromArg).toBe("coupons");
    expect(h.state.orderCol).toBe("created_at");
    expect(h.state.orderOpts).toEqual({ ascending: false });
  });

  it("non-admin -> 403 Forbidden and no coupon read occurs", async () => {
    h.state.isAdmin = false;

    const res = await fetch(`${baseUrl}/admin/coupons`, { method: "GET" });
    expect(res.status).toBe(403);
    expect(await readJson(res)).toEqual({ error: "Forbidden" });
    expect(h.state.fromArg).toBeNull();
  });
});
