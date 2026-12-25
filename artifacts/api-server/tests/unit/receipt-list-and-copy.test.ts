import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response, Router } from "express";

// The list of goods receipts, a reversed receipt's page, and the draft made from it. What is copied is decided in the
// database (supabase/tests/receipt_numbers_and_copy.test.sql); here: what the API asks for, what it answers, and that
// nobody without money.view gets a cost.
const mocks = vi.hoisted(() => ({ writeAudit: vi.fn() }));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAudit }));

import receiptsRouter from "../../src/routes/admin/receipts";
import { reversalReason } from "../../src/routes/admin/receipts-shared";

type Role = "owner" | "seller";
type Call = { table: string; method: string; args: unknown[] };

/** A fake client: every table answers with its rows, every rpc with its data, and all calls are kept. */
function client(tables: Record<string, unknown>, rpcs: Record<string, { data: unknown; error?: unknown }> = {}) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const picked = () => {
      const rows = tables[table];
      return typeof rows === "function" ? (rows as (c: Call[]) => unknown)(calls.filter((c) => c.table === table)) : rows;
    };
    const answer = (data: unknown) => ({ data: data ?? null, error: null, count: Array.isArray(data) ? data.length : null });
    const b: Record<string, unknown> = {};
    for (const method of ["select", "insert", "eq", "or", "ilike", "in", "order", "limit", "range"]) {
      b[method] = (...args: unknown[]) => { calls.push({ table, method, args }); return b; };
    }
    b.maybeSingle = b.single = async () => answer(picked());
    b.then = (done: (v: unknown) => unknown) => Promise.resolve(answer(picked())).then(done);
    return b;
  };
  const rpc = vi.fn(async (name: string, _args?: unknown) => ({ error: null, ...rpcs[name] }));
  return { from, rpc, calls };
}

async function invoke(method: "get" | "post", path: string, role: Role, admin: unknown, body: unknown = {}) {
  type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }> } };
  const route = (receiptsRouter as Router as unknown as { stack: Layer[] }).stack.find((l) => l.route?.path === path && l.route.methods[method])?.route;
  if (!route) throw new Error(`${method} ${path} missing`);
  let status = 200;
  let answer: unknown;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { answer = p; return this; },
  } as unknown as Response;
  const req = {
    params: { id: "r1" }, body, query: {}, headers: {}, user: { id: "u1" },
    userRole: role === "owner" ? "admin" : "staff", permissions: new Set(["stock.view", "stock.manage"]),
    admin, log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  } as unknown as Request;
  await route.stack.at(-1)!.handle(req, res, vi.fn());
  return { status, body: answer as Record<string, unknown> };
}

const costKeys = (value: unknown) => JSON.stringify(value).match(/"[a-z_]*cost[a-z_]*":/g) ?? [];

beforeEach(() => vi.clearAllMocks());

describe("GET /admin/receipts", () => {
  const head = (id: string) => ({
    id, receipt_number: `GR-2026-000${id}`, posting_date: "2026-12-23T08:00:00Z", reference_note: "INV-7", note: null, status: "draft",
    transaction_id: null, created_at: "", updated_at: "", suppliers: { id: "s1", name: "Baku Gift" },
  });
  const list = () => client(
    { goods_receipts: [head("1"), head("2")], goods_receipt_costs: [{ receipt_id: "1", additional_costs: "10.00" }] },
    { goods_receipt_totals: { data: [{ receipt_id: "1", line_count: 2, total_quantity: 3, lines_cost: "75.50" }] } },
  );

  it("gives lines, units and the amount with extra costs; a receipt with no lines has zeros", async () => {
    const db = list();
    const { body } = await invoke("get", "/admin/receipts", "owner", db);
    expect(body.items).toMatchObject([
      { id: "1", reference_note: "INV-7", line_count: 2, total_quantity: 3, total_cost: 85.5, additional_costs: 10 },
      { id: "2", line_count: 0, total_quantity: 0, total_cost: 0, additional_costs: 0 },
    ]);
    expect(db.rpc.mock.calls).toEqual([["goods_receipt_totals", { p_receipt_ids: ["1", "2"] }]]);
  });

  it("never asks for lines by id: the address must not grow with the invoices", async () => {
    const db = list();
    await invoke("get", "/admin/receipts", "owner", db);
    expect(db.calls.map((c) => c.table)).not.toContain("goods_receipt_line_costs");
    expect(db.calls.map((c) => c.table)).not.toContain("goods_receipt_lines");
    expect(JSON.stringify(db.calls)).not.toContain("goods_receipt_lines");
  });

  it("without money.view it has lines and units, and no cost", async () => {
    const db = list();
    const { body } = await invoke("get", "/admin/receipts", "seller", db);
    expect(body.items).toMatchObject([{ line_count: 2, total_quantity: 3 }, { line_count: 0 }]);
    expect(costKeys(body)).toEqual([]);
    expect(db.calls.map((c) => c.table)).not.toContain("goods_receipt_costs");
  });

  it("a failed count is an error, not a list of zeros", async () => {
    const db = client({ goods_receipts: [head("1")] }, { goods_receipt_totals: { data: null, error: { code: "42501", message: "no" } } });
    expect((await invoke("get", "/admin/receipts", "owner", db)).status).toBe(500);
  });
});

describe("POST /admin/receipts", () => {
  it("leaves the number to the database", async () => {
    const db = client({ goods_receipts: { id: "r9", receipt_number: "GR-2026-0005", status: "draft" } });
    const { status, body } = await invoke("post", "/admin/receipts", "owner", db, { note: "x" });
    expect(status).toBe(201);
    expect(body.receipt_number).toBe("GR-2026-0005");
    expect(db.calls.find((c) => c.method === "insert")!.args[0]).not.toHaveProperty("receipt_number");
  });
});

describe("GET /admin/receipts/:id", () => {
  const line = (n: number, options: unknown[]) => ({
    id: `l${n}`, receipt_id: "r1", variant_id: `v${n}`, quantity: "1.000", sort_order: n, created_at: "",
    goods_receipt_line_costs: [{ unit_cost: "5.00" }],
    product_variants: { id: `v${n}`, sku: `S${n}`, price: "9.00", unit_of_measure: "pcs", products: null, variant_option_values: options },
  });
  const option = (value: string, id: string, sort_order: number) => ({ product_option_values: { value, product_option_types: { id, sort_order } } });
  const receipt = (over: Record<string, unknown>) => ({
    id: "r1", receipt_number: "GR-2026-0004", supplier_id: null, posting_date: "", reference_note: null, note: null, status: "reversed",
    transaction_id: "t1", created_at: "", updated_at: "", posted_at: "", posted_by_user: null, copied_from_id: null,
    goods_receipt_lines: [line(1, [option("Böyük", "b", 2), option("Qırmızı", "a", 1)]), line(2, [])], ...over,
  });
  const read = async (role: Role, over: Record<string, unknown> = {}, linked: unknown = null, movement: unknown = null) => {
    const db = client({
      goods_receipts: (calls: Call[]) => (calls.filter((c) => c.method === "select").length === 1 ? receipt(over) : linked),
      goods_receipt_costs: null,
      stock_movements: movement,
    }, { receipt_landed_costs: { data: [] }, last_purchase_costs: { data: [] } });
    return { db, ...(await invoke("get", "/admin/receipts/:id", role, db)) };
  };
  const movement = { note: "Reversal of receipt GR-2026-0004: Qiymət: səhv yazılıb", created_at: "2026-12-23T09:00:00Z", users: { full_name: "Nigar" } };
  const next = { id: "r2", receipt_number: "GR-2026-0006" };

  it("a reversed receipt says why, when, by whom, and which draft replaced it", async () => {
    const { body, db } = await read("seller", {}, next, movement);
    expect(body).toMatchObject({
      reversal_reason: "Qiymət: səhv yazılıb", reversed_at: "2026-12-23T09:00:00Z", reversed_by_name: "Nigar", copy: next, copied_from: null,
    });
    expect(db.calls.filter((c) => c.table === "stock_movements" && c.method === "eq").map((c) => c.args)).toEqual([
      ["correlation_id", "t1"], ["reference_type", "goods_receipt_line"], ["reason", "return_to_supplier"],
    ]);
  });

  it("with nothing found the reason and the draft are null, not missing", async () => {
    expect((await read("owner")).body).toMatchObject({ reversal_reason: null, reversed_at: null, reversed_by_name: null, copy: null });
  });

  it("a draft made from a reversed receipt links back and has no reversal fields", async () => {
    const { body } = await read("owner", { status: "draft", copied_from_id: "r0" }, { id: "r0", receipt_number: "GR-2026-0003" });
    expect(body.copied_from).toEqual({ id: "r0", receipt_number: "GR-2026-0003" });
    expect(body).not.toHaveProperty("copy");
    expect(body).not.toHaveProperty("reversal_reason");
  });

  it("lines carry the option values in the product's order", async () => {
    const { body } = await read("owner");
    expect((body.lines as Array<{ options: string[] }>).map((l) => l.options)).toEqual([["Qırmızı", "Böyük"], []]);
  });

  it("line costs come with the lines, and are not even selected without money.view", async () => {
    const owner = await read("owner");
    expect((owner.body.lines as Array<{ unit_cost: number }>).map((l) => l.unit_cost)).toEqual([5, 5]);
    expect(owner.db.calls.map((c) => c.table)).not.toContain("goods_receipt_line_costs");
    const seller = await read("seller");
    expect(costKeys(seller.body)).toEqual([]);
    expect(JSON.stringify(seller.db.calls)).not.toMatch(/cost/);
  });
});

describe("reversalReason", () => {
  it("takes only a note of this receipt's reversal", () => {
    expect(reversalReason("Reversal of receipt GR-1: a: b", "GR-1")).toBe("a: b");
    expect(reversalReason("Reversal of receipt GR-1:  ", "GR-1")).toBeNull();
    expect(reversalReason("Reversal of receipt GR-12: a", "GR-1")).toBeNull();
    expect(reversalReason(null, "GR-1")).toBeNull();
  });
});

describe("POST /admin/receipts/:id/copy", () => {
  const made = { id: "r2", receipt_number: "GR-2026-0006", created: true };
  const copy = (answer: { data: unknown; error?: unknown }) => {
    const db = client({}, { copy_reversed_goods_receipt: answer });
    return invoke("post", "/admin/receipts/:id/copy", "seller", db).then((r) => ({ ...r, db }));
  };

  it("answers 201 with the new draft and writes one audit row", async () => {
    const { status, body, db } = await copy({ data: made });
    expect([status, body]).toEqual([201, made]);
    expect(db.rpc).toHaveBeenCalledExactlyOnceWith("copy_reversed_goods_receipt", { p_receipt_id: "r1", p_actor_id: "u1" });
    expect(mocks.writeAudit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      action: "copy_goods_receipt", entityType: "goods_receipt", entityId: "r2", details: { copied_from_id: "r1", receipt_number: "GR-2026-0006" },
    }));
  });

  it("a second press gets the same draft with 200 and no audit row", async () => {
    const { status, body } = await copy({ data: { ...made, created: false } });
    expect([status, body.id]).toEqual([200, "r2"]);
    expect(mocks.writeAudit).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown receipt and 409 for one that is not reversed", async () => {
    expect((await copy({ data: null, error: { code: "P0002", message: "Receipt not found" } })).status).toBe(404);
    const draft = await copy({ data: null, error: { code: "ST006", message: "Only a reversed receipt" } });
    expect([draft.status, draft.body.error]).toEqual([409, "invalid_status"]);
  });
});
