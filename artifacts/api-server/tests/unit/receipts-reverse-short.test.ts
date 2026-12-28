import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const V1 = "11111111-1111-4111-8111-111111111111";
const V2 = "22222222-2222-4222-8222-222222222222";

const h = vi.hoisted(() => {
  const init = () => ({
    rpcError: null as { code?: string; message: string } | null,
    variants: [] as Array<Record<string, unknown>>,
  });
  const state = init();
  return { state, reset: () => Object.assign(state, init()) };
});

function chain(result: () => { data: unknown; error: unknown }) {
  const c: Record<string, unknown> = {
    select: () => c,
    eq: () => c,
    in: () => c,
    maybeSingle: async () => result(),
    then: (res: (v: unknown) => void) => res(result()),
  };
  return c;
}

vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("./helpers/session-stub")).session));
vi.mock("./helpers/session-stub", () => ({
  session: (req: Record<string, unknown>, _res: unknown, next: () => void): void => {
    req.user = { id: "actor-1" };
    req.userRole = "admin";
    req.admin = {
      from(table: string) {
        if (table === "product_variants") return chain(() => ({ data: h.state.variants, error: null }));
        throw new Error(`Unexpected table: ${table}`);
      },
      async rpc() {
        return { data: null, error: h.state.rpcError };
      },
    };
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({
  runAuditedRpc: async (req: { admin: { rpc: () => Promise<{ data: unknown; error: unknown }> } }) => req.admin.rpc(),
}));

let server: Server;
let base: string;
beforeAll(async () => {
  const express = (await import("express")).default;
  const app = express();
  app.use(express.json());
  app.use((await import("../../src/routes/admin/receipts-post.ts")).default);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => h.reset());

const reverse = () =>
  fetch(`${base}/admin/receipts/r1/reverse`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reason: "wrong price" }),
  });

describe("POST /admin/receipts/:id/reverse ST008 short items (§3)", () => {
  it("returns 409 with resolved short item names, needed and available counts", async () => {
    h.state.rpcError = {
      code: "ST008",
      message: `Cannot reverse receipt GR-2026-0001: short items: ${V1} (SKU: CUP-RED): 2 on hand, 1 held, 5 received; ${V2} (SKU: N/A): 0 on hand, 0 held, 3 received`,
    };
    h.state.variants = [
      {
        id: V1,
        sku: "CUP-RED",
        products: { product_translations: [{ lang_code: "az", title: "Fincan" }] },
        variant_option_values: [
          { product_option_values: { value: "Qırmızı", product_option_types: { id: "o1", sort_order: 1 } } },
        ],
      },
      {
        id: V2,
        sku: null,
        products: { product_translations: [{ lang_code: "az", title: "Boşqab" }] },
        variant_option_values: [],
      },
    ];

    const res = await reverse();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "insufficient_stock",
      code: "ST008",
      items: [
        { variant_id: V1, title: "Fincan · Qırmızı (CUP-RED)", needed: 5, available: 1 },
        { variant_id: V2, title: "Boşqab", needed: 3, available: 0 },
      ],
    });
  });

  it("falls back to plain 409 when ST008 has no short items list in the message", async () => {
    h.state.rpcError = { code: "ST008", message: "ST008" };
    const res = await reverse();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "insufficient_stock", code: "ST008" });
  });
});
