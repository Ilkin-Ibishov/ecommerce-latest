import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { createStoreDb, StoreScopeError } from "../../src/lib/store-db";
import { STORE_SCOPED_TABLES, STORE_SCOPED_TABLES_AFTER_T1, FIRST_STORE_ID } from "../../src/lib/store-scope";
import { rpcAllowedForStore } from "../../src/lib/store-rpc";
import { hostFromRequest, isFirstStoreHost } from "../../src/middlewares/storeContext";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";

function fakeClient() {
  const calls: Array<[string, ...unknown[]]> = [];
  const chain: any = {};
  for (const m of ["select", "insert", "upsert", "update", "delete"]) {
    chain[m] = (...a: unknown[]) => {
      calls.push([m, ...a]);
      return chain;
    };
  }
  chain.eq = (...a: unknown[]) => {
    calls.push(["eq", ...a]);
    return chain;
  };
  const client: any = { from: vi.fn(() => chain), rpc: vi.fn(() => Promise.resolve({ data: null, error: null })) };
  return { client, calls };
}

describe("createStoreDb", () => {
  it("adds the store filter to select, update and delete", () => {
    for (const verb of ["select", "update", "delete"] as const) {
      const { client, calls } = fakeClient();
      const db = createStoreDb(client, A);
      if (verb === "select") db.from("products").select("*");
      if (verb === "update") db.from("products").update({ slug: "x" });
      if (verb === "delete") db.from("products").delete();
      expect(calls.at(-1)).toEqual(["eq", "store_id", A]);
    }
  });

  it("scopes post-T1 store tables including order_transfers", () => {
    const { client, calls } = fakeClient();
    const db = createStoreDb(client, A);
    db.from("order_transfers").select("order_id, amount");
    expect(calls.at(-1)).toEqual(["eq", "store_id", A]);
  });

  it("stamps store_id on insert and upsert rows", () => {
    const { client, calls } = fakeClient();
    const db = createStoreDb(client, A);
    db.from("products").insert([{ slug: "a", price: 1 }, { slug: "b", price: 1, store_id: A }]);
    expect(calls[0]).toEqual(["insert", [{ slug: "a", price: 1, store_id: A }, { slug: "b", price: 1, store_id: A }], undefined]);
    db.from("store_settings").upsert({ key: "k", value: "v" }, { onConflict: "store_id,key" });
    expect(calls[1][1]).toEqual({ key: "k", value: "v", store_id: A });
  });

  it("rejects rows and updates that name another store", () => {
    const { client } = fakeClient();
    const db = createStoreDb(client, A);
    expect(() => db.from("products").insert({ slug: "a", price: 1, store_id: B })).toThrow(StoreScopeError);
    expect(() => db.from("products").upsert([{ slug: "a", price: 1, store_id: B }])).toThrow(StoreScopeError);
    expect(() => db.from("products").update({ store_id: B })).toThrow(StoreScopeError);
  });

  it("refuses tables that are not store-scoped", () => {
    const { client } = fakeClient();
    const db = createStoreDb(client, A);
    expect(() => db.from("stores")).toThrow(StoreScopeError);
    expect(() => db.from("store_domains")).toThrow(StoreScopeError);
  });

  it("allows select-only on id-keyed views and never adds a store filter there", () => {
    const { client, calls } = fakeClient();
    const db = createStoreDb(client, A);
    db.from("product_variant_public_availability").select("product_id");
    expect(calls).toEqual([["select", "product_id"]]);
    expect((db.from("product_variant_public_availability") as unknown as Record<string, unknown>).insert).toBeUndefined();
  });

  it("needs a store id", () => {
    expect(() => createStoreDb(fakeClient().client, "")).toThrow(StoreScopeError);
  });

  it("limits store-unaware RPCs to the first store", () => {
    const { client } = fakeClient();
    // The project-wide phone lookup was dropped: nobody may call it, the first store included. Its name is gone from
    // the generated types too, so the call goes through a plain string signature to reach the runtime guard.
    const untypedRpc = (storeId: string) => createStoreDb(client, storeId).rpc as unknown as (fn: string, args: object) => unknown;
    expect(() => untypedRpc(A)("find_auth_user_by_phone", {})).toThrow();
    expect(() => untypedRpc(FIRST_STORE_ID)("find_auth_user_by_phone", {})).toThrow();
    // Per-store auth functions are open to every store.
    expect(rpcAllowedForStore("request_otp_code", A)).toBe(true);
    expect(rpcAllowedForStore("find_auth_user_id_by_email", A)).toBe(true);
    expect(rpcAllowedForStore("no_such_function", FIRST_STORE_ID)).toBe(false);
  });
});

describe("scoped table list", () => {
  it("equals the T1 migration list plus the store tables made after it", () => {
    const dir = resolve(import.meta.dirname, "../../../../supabase/migrations");
    const file = readdirSync(dir).find((f) => f.includes("t1_add_store_id_columns"))!;
    const sql = readFileSync(resolve(dir, file), "utf8");
    const block = sql.slice(sql.indexOf("ARRAY["), sql.indexOf("];"));
    const names = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect([...STORE_SCOPED_TABLES].sort()).toEqual([...names, ...STORE_SCOPED_TABLES_AFTER_T1].sort());
  });
});

describe("hostFromRequest", () => {
  it("prefers X-Store-Host, then Origin, lower-cases, rejects junk", () => {
    expect(hostFromRequest({ headers: { "x-store-host": "Shop.Example.az", origin: "https://other.az" } } as any)).toBe("shop.example.az");
    expect(hostFromRequest({ headers: { origin: "https://shop.example.az" } } as any)).toBe("shop.example.az");
    expect(hostFromRequest({ headers: { "x-store-host": "bad host!" } } as any)).toBeNull();
    expect(hostFromRequest({ headers: {} } as any)).toBeNull();
  });
});

describe("isFirstStoreHost", () => {
  it("maps localhost only when ALLOW_DEFAULT_STORE is enabled outside production, and listed legacy hosts always", () => {
    const prevEnv = process.env.NODE_ENV;
    const prevAllow = process.env.ALLOW_DEFAULT_STORE;
    process.env.LEGACY_FIRST_STORE_HOSTS = "old.example.app, other.app";
    process.env.NODE_ENV = "test";
    delete process.env.ALLOW_DEFAULT_STORE;
    expect(isFirstStoreHost("localhost")).toBe(false);
    expect(isFirstStoreHost("old.example.app")).toBe(true);
    expect(isFirstStoreHost("evil.example")).toBe(false);

    process.env.ALLOW_DEFAULT_STORE = "1";
    expect(isFirstStoreHost("localhost")).toBe(true);
    expect(isFirstStoreHost("127.0.0.1")).toBe(true);

    process.env.NODE_ENV = "production";
    expect(isFirstStoreHost("localhost")).toBe(false);
    expect(isFirstStoreHost("other.app")).toBe(true);

    process.env.NODE_ENV = prevEnv;
    if (prevAllow === undefined) delete process.env.ALLOW_DEFAULT_STORE;
    else process.env.ALLOW_DEFAULT_STORE = prevAllow;
    delete process.env.LEGACY_FIRST_STORE_HOSTS;
  });
});
