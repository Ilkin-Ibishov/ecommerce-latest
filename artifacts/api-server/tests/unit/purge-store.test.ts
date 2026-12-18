// purgeSharedStore: order of steps, default-store refusal, retry safety. The database function itself is tested in supabase/tests/purge_store_data.test.sql.
import { describe, it, expect, vi } from "vitest";

vi.mock("../../src/lib/supabase", () => ({ getAdminSupabase: vi.fn() }));

import { purgeSharedStore, DEFAULT_STORE_ID } from "../../src/lib/platform/purge-store";

const STORE = "00000000-0000-4000-8000-0000000000c1";

function fakeDb(opts: { rpcError?: string; users?: Array<{ id: string; email: string }> } = {}) {
  const calls: string[] = [];
  const bucketFiles: Record<string, Array<{ name: string; id: string | null }>> = {
    [STORE]: [{ name: "a.png", id: "1" }, { name: "sub", id: null }],
    [`${STORE}/sub`]: [{ name: "b.png", id: "2" }],
  };
  const db: any = {
    rpc: vi.fn(async (fn: string, args: any) => {
      calls.push(`rpc:${fn}:${args.p_store_id}`);
      return opts.rpcError ? { data: null, error: { message: opts.rpcError } } : { data: { suppliers: 2 }, error: null };
    }),
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string) => ({ data: bucket === "product-images" ? bucketFiles[prefix] ?? [] : [], error: null }),
        remove: async (paths: string[]) => { calls.push(`remove:${bucket}:${paths.join(",")}`); return { error: null }; },
      }),
    },
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: opts.users ?? [] }, error: null }),
        deleteUser: async (id: string) => { calls.push(`deleteUser:${id}`); return { error: null }; },
      },
    },
  };
  return { db, calls };
}

describe("purgeSharedStore", () => {
  it("refuses the default store without touching the database", async () => {
    const { db, calls } = fakeDb();
    await expect(purgeSharedStore(DEFAULT_STORE_ID, db)).rejects.toThrow(/default store/);
    expect(calls).toEqual([]);
  });

  it("runs the database function first, then storage, then only this store's Auth users", async () => {
    const { db, calls } = fakeDb({
      users: [
        { id: "u1", email: `123.${STORE}@phoneauth.internal` },
        { id: "u2", email: "999.00000000-0000-4000-8000-0000000000c2@phoneauth.internal" },
        { id: "u3", email: "someone@example.com" },
      ],
    });
    const out = await purgeSharedStore(STORE, db);
    expect(calls).toEqual([
      `rpc:purge_store_data:${STORE}`,
      `remove:product-images:${STORE}/a.png,${STORE}/sub/b.png`,
      "deleteUser:u1",
    ]);
    expect(out).toEqual({ tables: { suppliers: 2 }, storageObjectsRemoved: 2, authUsersRemoved: 1 });
  });

  it("stops before storage and Auth when the database function refuses", async () => {
    const { db, calls } = fakeDb({ rpcError: "store must be suspended before it is purged" });
    await expect(purgeSharedStore(STORE, db)).rejects.toThrow(/suspended/);
    expect(calls).toEqual([`rpc:purge_store_data:${STORE}`]);
  });
});
