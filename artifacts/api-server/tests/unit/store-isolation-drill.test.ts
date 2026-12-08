// Two-store drill (issue #231), offline. (1) The export route returns nothing of store B when asked for store A.
// (2) purgeSharedStore for A removes A's storage objects in every bucket and leaves B's (and a store whose id starts with A's) alone.
// The database half of the purge is proved in supabase/tests/purge_store_data.test.sql, which runs in CI.
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

const hoisted = vi.hoisted(() => ({ db: null as any }));
vi.mock("../../src/middlewares/requireSuperAdmin", () => ({ requireSuperAdmin: (_req: any, _res: any, next: any) => next() }));
vi.mock("../../src/lib/supabase", () => ({ getAdminSupabase: () => hoisted.db }));

import exportRouter from "../../src/routes/platform/store-export";
import { EXPORT_TABLES } from "../../src/lib/platform/store-export-tables";
import { purgeSharedStore } from "../../src/lib/platform/purge-store";

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";
const A_LOOKALIKE = `${A}x`; // storage prefixes are folders, so this must not be matched by A's prefix

// ---------- export ----------
type Row = Record<string, unknown>;
function seed(): Record<string, Row[]> {
  const t: Record<string, Row[]> = {
    stores: [{ id: A, slug: "store-a" }, { id: B, slug: "store-b" }],
    store_domains: [{ store_id: A, hostname: "a.example.invalid" }, { store_id: B, hostname: "b.example.invalid" }],
  };
  for (const [table] of EXPORT_TABLES) {
    t[table] = [
      { store_id: A, id: `${table}-a`, marker: "OWNED-BY-A" },
      { store_id: B, id: `${table}-b`, marker: "OWNED-BY-B" },
    ];
  }
  return t;
}

function exportDb(tables: Record<string, Row[]>, queries: Array<{ table: string; filters: Record<string, unknown> }>) {
  const from = (table: string) => {
    const filters: Record<string, unknown> = {};
    let lo = 0;
    let hi = Infinity;
    const rows = () => (tables[table] ?? []).filter((r) => Object.entries(filters).every(([k, v]) => r[k] === v)).slice(lo, hi === Infinity ? undefined : hi + 1);
    const q: any = {
      select: () => q,
      eq: (c: string, v: unknown) => { filters[c] = v; return q; },
      order: () => q,
      range: (a: number, b: number) => { lo = a; hi = b; queries.push({ table, filters }); return Promise.resolve({ data: rows(), error: null }); },
      maybeSingle: () => { queries.push({ table, filters }); return Promise.resolve({ data: rows()[0] ?? null, error: null }); },
      then: (res: any, rej: any) => { queries.push({ table, filters }); return Promise.resolve({ data: rows(), error: null }).then(res, rej); },
    };
    return q;
  };
  return { from };
}

describe("store export, two stores", () => {
  let server: Server;
  let base: string;
  const queries: Array<{ table: string; filters: Record<string, unknown> }> = [];

  beforeAll(async () => {
    hoisted.db = exportDb(seed(), queries);
    const app = express();
    app.use("/api", exportRouter);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/platform/store-export`;
  });
  afterAll(() => { server.close(); });

  it("contains every tenant table of A and no row, id or marker of B", async () => {
    const res = await fetch(`${base}/${A}`);
    expect(res.status).toBe(200);
    const text = await res.text();
    const parts = text.trim().split("\n").map((l) => JSON.parse(l) as { table?: string; rows?: Row[]; error?: string });
    expect(parts.some((p) => p.error)).toBe(false);

    const tables = parts.map((p) => p.table);
    for (const [table] of EXPORT_TABLES) expect(tables).toContain(table);
    expect(tables).toContain("stores");
    expect(tables).toContain("store_domains");
    expect(tables).not.toContain("messaging_credentials");

    expect(text).not.toContain(B);
    expect(text).not.toContain("OWNED-BY-B");
    expect(text).not.toContain("b.example.invalid");
    for (const p of parts) for (const row of p.rows ?? []) expect([row.id, row.store_id]).toContain(A);
    expect(text).toContain("OWNED-BY-A");
  });

  it("scopes every query to the requested store", () => {
    expect(queries.length).toBeGreaterThan(EXPORT_TABLES.length);
    for (const q of queries) {
      const scoped = q.table === "stores" ? q.filters.id : q.filters.store_id;
      expect(scoped, `query on ${q.table} must be filtered to the store`).toBe(A);
    }
  });

  it("answers 404 for an unknown store and 400 for a malformed id", async () => {
    expect((await fetch(`${base}/00000000-0000-4000-8000-0000000000ff`)).status).toBe(404);
    expect((await fetch(`${base}/not-a-uuid`)).status).toBe(400);
  });
});

// ---------- purge: storage ----------
function storageDb(buckets: Record<string, Set<string>>, rpcCalls: string[]) {
  const children = (bucket: string, prefix: string) => {
    const seen = new Map<string, boolean>(); // name -> isFile
    for (const p of buckets[bucket] ?? []) {
      if (!p.startsWith(`${prefix}/`)) continue;
      const rest = p.slice(prefix.length + 1);
      const [head, ...tail] = rest.split("/");
      seen.set(head, tail.length === 0);
    }
    return [...seen].sort(([x], [y]) => x.localeCompare(y)).map(([name, isFile]) => ({ name, id: isFile ? `id-${name}` : null }));
  };
  return {
    rpc: async (fn: string, args: { p_store_id: string }) => { rpcCalls.push(`${fn}:${args.p_store_id}`); return { data: {}, error: null }; },
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string, o: { limit: number; offset: number }) => ({ data: children(bucket, prefix).slice(o.offset, o.offset + o.limit), error: null }),
        remove: async (paths: string[]) => { for (const p of paths) buckets[bucket]?.delete(p); return { error: null }; },
      }),
    },
    auth: { admin: { listUsers: async () => ({ data: { users: [] }, error: null }), deleteUser: async () => ({ error: null }) } },
  } as any;
}

describe("purgeSharedStore storage, two stores", () => {
  function fixture() {
    const many = Array.from({ length: 250 }, (_, i) => `${A}/p${String(i).padStart(3, "0")}.png`); // more than one page
    return {
      "product-images": new Set([...many, `${A}/nested/deep/x.png`, `${B}/keep1.png`, `${B}/nested/keep2.png`, `${A_LOOKALIKE}/keep3.png`]),
      "site-assets": new Set([`${A}/logo.png`, `${A}/banners/b1.png`, `${B}/logo.png`]),
    } as Record<string, Set<string>>;
  }

  it("removes every object under A's prefix in both buckets and nothing else", async () => {
    const buckets = fixture();
    const rpc: string[] = [];
    const out = await purgeSharedStore(A, storageDb(buckets, rpc));

    expect(rpc).toEqual([`purge_store_data:${A}`]);
    expect(out.storageObjectsRemoved).toBe(250 + 1 + 2);
    for (const set of Object.values(buckets)) for (const p of set) expect(p.startsWith(`${A}/`)).toBe(false);
    expect([...buckets["product-images"]].sort()).toEqual([`${A_LOOKALIKE}/keep3.png`, `${B}/keep1.png`, `${B}/nested/keep2.png`].sort());
    expect([...buckets["site-assets"]]).toEqual([`${B}/logo.png`]);
  });

  it("is safe to run again: the second run removes nothing and still leaves B", async () => {
    const buckets = fixture();
    await purgeSharedStore(A, storageDb(buckets, []));
    const again = await purgeSharedStore(A, storageDb(buckets, []));
    expect(again.storageObjectsRemoved).toBe(0);
    expect(buckets["site-assets"].has(`${B}/logo.png`)).toBe(true);
  });
});
