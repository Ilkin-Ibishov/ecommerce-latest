import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const h = vi.hoisted(() => {
  const state: {
    orderFound: boolean;
    orderError: { message: string } | null;
    writeError: { message: string } | null;
    upsertCalls: Array<{ values: Record<string, unknown>; options: unknown }>;
    deleteCalls: Array<{ col: string; val: unknown }>;
  } = {
    orderFound: true,
    orderError: null,
    writeError: null,
    upsertCalls: [],
    deleteCalls: [],
  };

  const writeAudit = vi.fn();

  function reset() {
    state.orderFound = true;
    state.orderError = null;
    state.writeError = null;
    state.upsertCalls = [];
    state.deleteCalls = [];
    writeAudit.mockReset();
  }

  return { state, writeAudit, reset };
});

vi.mock("../src/middlewares/requireAdmin", () => ({
  requireAdmin: (
    req: { admin?: unknown; user?: unknown },
    _res: unknown,
    next: () => void,
  ): void => {
    req.user = { id: "admin-user" };
    req.admin = {
      from(table: string) {
        if (table === "orders") {
          return {
            select(_cols: string) {
              return {
                eq(_col: string, id: string) {
                  return {
                    maybeSingle() {
                      if (h.state.orderError) {
                        return Promise.resolve({ data: null, error: h.state.orderError });
                      }
                      return Promise.resolve({
                        data: h.state.orderFound ? { id } : null,
                        error: null,
                      });
                    },
                  };
                },
              };
            },
          };
        }
        if (table === "order_admin_notes") {
          return {
            upsert(values: Record<string, unknown>, options: unknown) {
              h.state.upsertCalls.push({ values, options });
              return Promise.resolve({ error: h.state.writeError });
            },
            delete() {
              return {
                eq(col: string, val: unknown) {
                  h.state.deleteCalls.push({ col, val });
                  return Promise.resolve({ error: h.state.writeError });
                },
              };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    next();
  },
}));

vi.mock("../src/lib/audit", () => ({
  writeAudit: h.writeAudit,
}));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const express = (await import("express")).default;
  const ordersRouter = (await import("../src/routes/admin/orders")).default;

  const app = express();
  app.use(express.json());
  app.use(ordersRouter);

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  h.reset();
});

describe("PATCH /admin/orders/:id/notes", () => {
  it("upserts a trimmed note and writes an audit entry (200)", async () => {
    const res = await fetch(`${baseUrl}/admin/orders/order-123/notes`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: "  Call before delivery  " }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(h.state.deleteCalls).toHaveLength(0);
    expect(h.state.upsertCalls).toHaveLength(1);
    expect(h.state.upsertCalls[0]).toEqual({
      values: {
        order_id: "order-123",
        notes: "Call before delivery",
        updated_at: expect.any(String),
      },
      options: { onConflict: "order_id" },
    });
    expect(h.writeAudit).toHaveBeenCalledTimes(1);
    expect(h.writeAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "admin-user",
        action: "update_order_notes",
        entityType: "order",
        entityId: "order-123",
        details: { admin_notes: "Call before delivery" },
      }),
    );
  });

  it("deletes the row on a blank note and writes an audit entry (200)", async () => {
    const res = await fetch(`${baseUrl}/admin/orders/order-123/notes`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: "   \n\t  " }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(h.state.upsertCalls).toHaveLength(0);
    expect(h.state.deleteCalls).toEqual([{ col: "order_id", val: "order-123" }]);
    expect(h.writeAudit).toHaveBeenCalledTimes(1);
    expect(h.writeAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "admin-user",
        action: "update_order_notes",
        entityType: "order",
        entityId: "order-123",
        details: { admin_notes: "" },
      }),
    );
  });

  it("returns 404 for an unknown order with no write and no audit", async () => {
    h.state.orderFound = false;

    const res = await fetch(`${baseUrl}/admin/orders/missing-order/notes`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: "Some note" }),
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
    expect(h.state.upsertCalls).toHaveLength(0);
    expect(h.state.deleteCalls).toHaveLength(0);
    expect(h.writeAudit).not.toHaveBeenCalled();
  });

  it("returns 500 on a failed upsert and does not call writeAudit", async () => {
    h.state.writeError = { message: "write failed" };

    const res = await fetch(`${baseUrl}/admin/orders/order-123/notes`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: "Some note" }),
    });

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "write failed" });
    expect(h.state.upsertCalls).toHaveLength(1);
    expect(h.writeAudit).not.toHaveBeenCalled();
  });
});
