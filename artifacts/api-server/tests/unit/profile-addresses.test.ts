import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

// #501 (docs/archive/design-notes/delivery-v2-phase-2.md §2): the customer's address book routes. The user always comes from
// the token, writes go through the database functions, and their refusals become 4xx answers.
const h = vi.hoisted(() => ({
  rpcCalls: [] as Array<{ fn: string; params: Record<string, unknown> }>,
  rpcError: null as { code?: string; message: string } | null,
  listedFor: [] as string[],
}));

vi.mock("../../src/middlewares/requireUser", () => ({
  requireUser: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.authUser = { id: "user-1" };
    next();
  },
}));
// The real store wrapper over a fake client, so a table the wrapper refuses fails here as it would in production.
vi.mock("../../src/lib/store-db", async (orig) => {
  const real = await orig<typeof import("../../src/lib/store-db")>();
  const client = {
    from: () => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (_col: string, value: string) => { h.listedFor.push(value); return chain; },
        order: () => chain,
        then: (res: (v: unknown) => void) => res({ data: [{ id: "a1", address_line: "Nizami 3", is_default: true }], error: null }),
      };
      return chain;
    },
    async rpc(fn: string, params: Record<string, unknown>) {
      h.rpcCalls.push({ fn, params });
      return { data: null, error: h.rpcError };
    },
  } as unknown as Parameters<typeof real.createStoreDb>[0];
  return { ...real, storeDb: () => real.createStoreDb(client, "aaaaaaaa-0000-4000-8000-000000000001") };
});

let server: Server;
let base: string;
beforeAll(async () => {
  const express = (await import("express")).default;
  const app = express();
  app.use(express.json());
  app.use((await import("../../src/routes/profile-addresses")).default);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => { h.rpcCalls = []; h.rpcError = null; h.listedFor = []; });

const send = (method: string, path: string, body?: unknown) =>
  fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

describe("/profile/addresses", () => {
  it("lists only the signed-in customer's addresses", async () => {
    const res = await send("GET", "/profile/addresses");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ id: "a1", address_line: "Nizami 3", is_default: true }]);
    expect(h.listedFor).toContain("user-1");
  });

  it("adds an address for the token's user and answers the new list", async () => {
    const res = await send("POST", "/profile/addresses", { label: "Ev", city: "Bakı", address_line: "Nizami 3", floor: "5" });
    expect(res.status).toBe(201);
    expect(h.rpcCalls[0]).toMatchObject({ fn: "save_customer_address", params: { p_user: "user-1", p_id: undefined } });
    expect(h.rpcCalls[0]!.params.p_data).toMatchObject({ label: "Ev", address_line: "Nizami 3", floor: "5" });
  });

  it("refuses an address without text, an unknown key or a detail over 100 characters", async () => {
    expect((await send("POST", "/profile/addresses", { address_line: "  " })).status).toBe(400);
    expect((await send("POST", "/profile/addresses", { address_line: "X", user_id: "other" })).status).toBe(400);
    expect((await send("POST", "/profile/addresses", { address_line: "X", landmark: "a".repeat(101) })).status).toBe(400);
    expect(h.rpcCalls).toHaveLength(0);
  });

  it("keeps a map pin inside Azerbaijan and refuses half a pin or one abroad (#502)", async () => {
    expect((await send("POST", "/profile/addresses", { address_line: "X", lat: 40.5, lng: 49.9 })).status).toBe(201);
    expect(h.rpcCalls[0]!.params.p_data).toMatchObject({ lat: 40.5, lng: 49.9 });
    expect((await send("POST", "/profile/addresses", { address_line: "X", lat: 40.5 })).status).toBe(400);
    expect((await send("PATCH", "/profile/addresses/a1", { lng: 49.9 })).status).toBe(400);
    expect((await send("POST", "/profile/addresses", { address_line: "X", lat: 48.85, lng: 2.35 })).status).toBe(400);
    expect(h.rpcCalls).toHaveLength(1);
  });

  it("refuses an empty edit", async () => {
    expect((await send("PATCH", "/profile/addresses/a1", {})).status).toBe(400);
    expect(h.rpcCalls).toHaveLength(0);
  });

  it("answers the 10-address limit as 409 and another account's address as 404", async () => {
    h.rpcError = { code: "CA001", message: "An account keeps at most 10 addresses" };
    const limit = await send("POST", "/profile/addresses", { address_line: "X" });
    expect(limit.status).toBe(409);
    expect(await limit.json()).toMatchObject({ error: "address_limit" });
    h.rpcError = { code: "CA002", message: "Address not found" };
    expect((await send("PATCH", "/profile/addresses/a9", { address_line: "X" })).status).toBe(404);
    expect((await send("DELETE", "/profile/addresses/a9")).status).toBe(404);
  });

  it("edits, sets the default and deletes through the database functions", async () => {
    expect((await send("PATCH", "/profile/addresses/a1", { floor: "6" })).status).toBe(200);
    expect((await send("POST", "/profile/addresses/a1/default")).status).toBe(200);
    expect((await send("DELETE", "/profile/addresses/a1")).status).toBe(200);
    expect(h.rpcCalls[0]!.params.p_data).toEqual({ floor: "6" });
    expect(h.rpcCalls.map((c) => [c.fn, c.params.p_user, c.params.p_id])).toEqual([
      ["save_customer_address", "user-1", "a1"],
      ["set_default_customer_address", "user-1", "a1"],
      ["delete_customer_address", "user-1", "a1"],
    ]);
  });
});
