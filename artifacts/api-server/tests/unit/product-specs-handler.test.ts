import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const h = vi.hoisted(() => {
  const init = () => ({
    specInsertError: null as { message: string } | null,
    rpcCalls: [] as Array<{ name: string; args: { p_payload?: { specs?: unknown } } }>,
  });
  const state = init();
  const writeAudit = vi.fn();
  const reset = () => {
    Object.assign(state, init());
    writeAudit.mockReset();
  };

  const makeBuilder = (table: string) => {
    const singleResult = { data: { id: "p-1" }, error: null };
    const builder: {
      [k: string]: unknown;
      then: Promise<{ data: Array<{ id: string }> | null; error: { message: string } | null }>["then"];
    } = {
      then(onFulfilled, onRejected) {
        const data = table === "products" ? [{ id: "p-1" }] : null;
        return Promise.resolve({ data, error: null }).then(onFulfilled, onRejected);
      },
      single: async () => singleResult,
      maybeSingle: async () => singleResult,
    };
    for (const method of ["select", "update", "upsert", "delete", "eq", "neq", "in", "order", "limit"]) {
      builder[method] = () => builder;
    }
    builder.insert = () => builder;
    return builder;
  };

  return { state, writeAudit, reset, makeBuilder };
});

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (
    req: { admin?: unknown; user?: unknown },
    _res: unknown,
    next: () => void,
  ): void => {
    req.user = { id: "admin-user" };
    req.admin = {
      from: (table: string) => h.makeBuilder(table),
      // CAT-007 / API-007: the PATCH writes product + specs atomically inside admin_save_product.
      rpc: (name: string, args: { p_payload?: { specs?: unknown } }) => {
        h.state.rpcCalls.push({ name, args });
        return Promise.resolve({ data: null, error: h.state.specInsertError });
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
  const productsRouter = (await import("../../src/routes/admin/products")).default;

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
  it("returns 500 and does not call writeAudit when the atomic save (incl. specs) fails", async () => {
    h.state.specInsertError = { message: "spec write failed" };

    const res = await patchProduct("p-1");

    expect(res.status).toBe(500);
    // API-013: DB error text is not leaked to the client.
    expect(await res.json()).toEqual({ error: "Internal server error" });
    expect(h.state.rpcCalls).toHaveLength(1);
    expect(h.writeAudit).not.toHaveBeenCalled();
  });

  it("returns 200 and writes an audit entry when product_specs insert succeeds", async () => {
    const res = await patchProduct("p-1");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(h.state.rpcCalls).toHaveLength(1);
    expect(h.state.rpcCalls[0].name).toBe("admin_save_product");
    expect(h.state.rpcCalls[0].args.p_payload?.specs).toEqual([
      { spec_key: "Color", spec_value: "Red", sort_order: 0 },
    ]);
    expect(h.writeAudit).toHaveBeenCalledTimes(1);
  });
});
