import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const h = vi.hoisted(() => {
  const init = () => ({
    specInsertError: null as { message: string } | null,
    specInserts: [] as unknown[],
  });
  const state = init();
  const writeAudit = vi.fn();
  const reset = () => {
    Object.assign(state, init());
    writeAudit.mockReset();
  };

  const makeBuilder = (table: string) => {
    let isInsert = false;
    const singleResult = { data: { id: "p-1" }, error: null };
    const builder: {
      [k: string]: unknown;
      then: Promise<{ data: Array<{ id: string }> | null; error: { message: string } | null }>["then"];
    } = {
      then(onFulfilled, onRejected) {
        const error = table === "product_specs" && isInsert ? state.specInsertError : null;
        const data = table === "products" ? [{ id: "p-1" }] : null;
        return Promise.resolve({ data, error }).then(onFulfilled, onRejected);
      },
      single: async () => singleResult,
      maybeSingle: async () => singleResult,
    };
    for (const method of ["select", "update", "upsert", "delete", "eq", "neq", "in", "order", "limit"]) {
      builder[method] = () => builder;
    }
    builder.insert = (rows: unknown) => {
      isInsert = true;
      if (table === "product_specs") state.specInserts.push(rows);
      return builder;
    };
    return builder;
  };

  return { state, writeAudit, reset, makeBuilder };
});

vi.mock("../src/middlewares/requireAdmin", () => ({
  requireAdmin: (
    req: { admin?: unknown; user?: unknown },
    _res: unknown,
    next: () => void,
  ): void => {
    req.user = { id: "admin-user" };
    req.admin = {
      from: (table: string) => h.makeBuilder(table),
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
  const productsRouter = (await import("../src/routes/admin/products")).default;

  const app = express();
  app.use(express.json());
  app.use(productsRouter);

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

const patchProduct = (id: string) =>
  fetch(`${baseUrl}/admin/products/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      slug: "s",
      price: 10,
      specs: [{ spec_key: "Color", spec_value: "Red", sort_order: 0 }],
    }),
  });

describe("PATCH /admin/products/:id product_specs error handling", () => {
  it("returns 500 and does not call writeAudit when product_specs insert fails", async () => {
    h.state.specInsertError = { message: "spec write failed" };

    const res = await patchProduct("p-1");

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "spec write failed" });
    expect(h.state.specInserts).toHaveLength(1);
    expect(h.writeAudit).not.toHaveBeenCalled();
  });

  it("returns 200 and writes an audit entry when product_specs insert succeeds", async () => {
    const res = await patchProduct("p-1");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(h.state.specInserts).toEqual([
      [{ product_id: "p-1", spec_key: "Color", spec_value: "Red", sort_order: 0 }],
    ]);
    expect(h.writeAudit).toHaveBeenCalledTimes(1);
  });
});
