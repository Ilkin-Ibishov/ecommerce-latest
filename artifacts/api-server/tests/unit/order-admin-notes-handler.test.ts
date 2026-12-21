import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const h = vi.hoisted(() => {
  const init = () => ({
    orderFound: true,
    orderError: null as { message: string } | null,
    writeError: null as { message: string } | null,
    upsertCalls: [] as Array<{ values: Record<string, unknown>; options: unknown }>,
    deleteCalls: [] as Array<{ col: string; val: unknown }>,
  });
  const state = init();
  const writeAudit = vi.fn();
  const reset = () => {
    Object.assign(state, init());
    writeAudit.mockReset();
  };
  return { state, writeAudit, reset };
});

vi.mock("../../src/middlewares/requireAdmin", () => ({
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
            select: (_cols: string) => ({
              eq: (_col: string, id: string) => ({
                maybeSingle: async () =>
                  h.state.orderError
                    ? { data: null, error: h.state.orderError }
                    : { data: h.state.orderFound ? { id } : null, error: null },
              }),
            }),
          };
        }
        if (table === "order_admin_notes") {
          return {
            upsert: async (values: Record<string, unknown>, options: unknown) => {
              h.state.upsertCalls.push({ values, options });
              return { error: h.state.writeError };
            },
            delete: () => ({
              eq: async (col: string, val: unknown) => {
                h.state.deleteCalls.push({ col, val });
                return { error: h.state.writeError };
              },
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    next();
  },
}));

vi.mock("../../src/lib/audit", () => ({
  writeAudit: h.writeAudit,
}));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const express = (await import("express")).default;
  const ordersRouter = (await import("../../src/routes/admin/orders")).default;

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

const patchNotes = (id: string, notes: string) =>
  fetch(`${baseUrl}/admin/orders/${id}/notes`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ notes }),
  });

describe("PATCH /admin/orders/:id/notes", () => {
  it("upserts a trimmed note and writes an audit entry (200)", async () => {
    const res = await patchNotes("order-123", "  Call before delivery  ");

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
    const res = await patchNotes("order-123", "   \n\t  ");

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

    const res = await patchNotes("missing-order", "Some note");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
    expect(h.state.upsertCalls).toHaveLength(0);
    expect(h.state.deleteCalls).toHaveLength(0);
    expect(h.writeAudit).not.toHaveBeenCalled();
  });

  it("returns 500 on a failed upsert and does not call writeAudit", async () => {
    h.state.writeError = { message: "write failed" };

    const res = await patchNotes("order-123", "Some note");

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal server error" });
    expect(h.state.upsertCalls).toHaveLength(1);
    expect(h.writeAudit).not.toHaveBeenCalled();
  });
});
