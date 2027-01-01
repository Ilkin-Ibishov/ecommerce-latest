import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response, Router } from "express";

// #939: GET /admin/products/:id/purchases, the product page's "Alış" panel. Which receipts count (posted only, the
// product's own lines) is asked of PostgREST; here: what the route asks for, what it answers, and that nobody
// without money.view gets a cost key.
import receiptsRouter from "../../src/routes/admin/receipts";
import { openingCostRange } from "../../src/routes/admin/product-purchases-shape";
import { ROUTE_PERMISSIONS } from "../../src/lib/route-permissions";

const PRODUCT = "aaaaaaaa-0000-4000-8000-000000000001";
type Call = { table: string; method: string; args: unknown[] };

/** A fake client: each table answers with its rows (or a function of the calls made on it); every call is kept. */
function client(tables: Record<string, unknown>, rpcs: Record<string, (args: unknown) => unknown> = {}, count?: number) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const answer = () => {
      const rows = tables[table];
      const data = typeof rows === "function" ? (rows as (c: Call[]) => unknown)(calls.filter((c) => c.table === table)) : rows;
      return { data: data ?? null, error: null, count: table === "goods_receipts" ? count ?? (Array.isArray(data) ? data.length : 0) : null };
    };
    const b: Record<string, unknown> = {};
    for (const method of ["select", "eq", "in", "gt", "order", "limit"]) {
      b[method] = (...args: unknown[]) => { calls.push({ table, method, args }); return b; };
    }
    b.maybeSingle = async () => {
      const a = answer();
      return { ...a, data: Array.isArray(a.data) ? a.data[0] ?? null : a.data };
    };
    b.then = (done: (v: unknown) => unknown) => Promise.resolve(answer()).then(done);
    return b;
  };
  const rpc = vi.fn(async (name: string, args: unknown) => ({ data: rpcs[name]?.(args) ?? null, error: null }));
  return { from, rpc, calls };
}

async function invoke(admin: unknown, opts: { seesCost: boolean; id?: string }) {
  type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }> } };
  const route = (receiptsRouter as Router as unknown as { stack: Layer[] }).stack
    .find((l) => l.route?.path === "/admin/products/:id/purchases" && l.route.methods.get)?.route;
  if (!route) throw new Error("GET /admin/products/:id/purchases missing");
  let status = 200;
  let body: unknown;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; return this; },
  } as unknown as Response;
  // The Stockkeeper template: stock.view without money.view. The owner (userRole admin) passes every check.
  const req = {
    params: { id: opts.id ?? PRODUCT }, body: {}, query: {}, headers: {}, user: { id: "u1" },
    userRole: opts.seesCost ? "admin" : "staff", permissions: new Set(["products.view", "stock.view", "stock.manage", "stock.adjust"]),
    admin, log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  } as unknown as Request;
  await route.stack.at(-1)!.handle(req, res, vi.fn());
  return { status, body: body as Record<string, unknown> };
}

const costKeys = (value: unknown) => JSON.stringify(value).match(/"[a-z_]*cost[a-z_]*":/g) ?? [];

function receiptRow(n: number, lines: unknown[], extra: Record<string, unknown> = {}) {
  return {
    id: `r${n}`, receipt_number: `GR-2026-000${n}`, reference_note: n === 1 ? "INV-7" : null,
    posted_at: `2026-12-2${n}T08:00:00Z`, posting_date: `2026-12-2${n}T07:00:00Z`,
    suppliers: n === 2 ? null : { id: "s1", name: "Baku Gift" }, goods_receipt_lines: lines, ...extra,
  };
}

function line(id: string, variant: string, qty: string, cost: string | null, options: string[] = [], sort = 0, unit?: string) {
  return {
    id, receipt_id: "x", variant_id: variant, quantity: qty, sort_order: sort, created_at: "",
    ...(cost === null ? {} : { goods_receipt_line_costs: { unit_cost: cost } }),
    product_variants: {
      id: variant, sku: `SKU-${variant}`, price: "20", ...(unit ? { unit_of_measure: unit } : {}),
      variant_option_values: options.map((value, i) => ({ product_option_values: { value, product_option_types: { id: `t${i}`, sort_order: i } } })),
    },
  };
}

beforeEach(() => vi.clearAllMocks());

describe("GET /admin/products/:id/purchases (#939)", () => {
  it("is guarded by stock.view", () => {
    expect(ROUTE_PERMISSIONS["GET /admin/products/:id/purchases"]).toBe("stock.view");
  });

  it("AC5: asks for posted receipts only, with the product's lines, newest first, at most 5, counted", async () => {
    const db = client({ goods_receipts: [] }, {}, 0);
    await invoke(db, { seesCost: false });
    const calls = db.calls.filter((c) => c.table === "goods_receipts");
    const select = String(calls.find((c) => c.method === "select")?.args[0]);
    expect(select).toMatch(/goods_receipt_lines!inner/);
    expect(select).toMatch(/product_variants!inner/);
    expect(select).toMatch(/unit_of_measure/);
    expect(select).not.toMatch(/goods_receipt_line_costs/);
    expect(calls.find((c) => c.method === "select")?.args[1]).toEqual({ count: "exact" });
    expect(calls.filter((c) => c.method === "eq").map((c) => c.args)).toEqual([
      ["status", "posted"],
      ["goods_receipt_lines.product_variants.product_id", PRODUCT],
    ]);
    expect(calls.filter((c) => c.method === "order").map((c) => c.args[0])).toEqual(["posted_at", "posting_date", "id"]);
    expect(calls.find((c) => c.method === "limit")?.args).toEqual([5]);
  });

  it("AC1-AC3: shapes receipts with supplier, invoice number, time and the product's lines with their options", async () => {
    const db = client({
      goods_receipts: [
        receiptRow(1, [line("l2", "v2", "2", null, ["Blue", "L"], 1, "pcs"), line("l1", "v1", "4.000", null, ["Red", "M"], 0, "kg")]),
        receiptRow(2, [line("l3", "v1", "10", null)], { posted_at: null }),
      ],
    }, {}, 7);
    const { status, body } = await invoke(db, { seesCost: false });
    expect(status).toBe(200);
    expect(body).toEqual({
      total: 7,
      items: [
        {
          receipt_id: "r1", receipt_number: "GR-2026-0001", reference_note: "INV-7", received_at: "2026-12-21T08:00:00Z",
          supplier_id: "s1", supplier_name: "Baku Gift",
          lines: [
            { variant_id: "v1", sku: "SKU-v1", unit_of_measure: "kg", options: ["Red", "M"], quantity: 4 },
            { variant_id: "v2", sku: "SKU-v2", unit_of_measure: "pcs", options: ["Blue", "L"], quantity: 2 },
          ],
        },
        {
          // No posted_at (an old receipt): its posting date, as last_purchase_costs orders.
          receipt_id: "r2", receipt_number: "GR-2026-0002", reference_note: null, received_at: "2026-12-22T07:00:00Z",
          supplier_id: null, supplier_name: null,
          lines: [{ variant_id: "v1", sku: "SKU-v1", unit_of_measure: "pcs", options: [], quantity: 10 }],
        },
      ],
    });
  });

  it("AC4: without money.view the answer holds no cost key and no cost read is made", async () => {
    const db = client({ goods_receipts: [receiptRow(1, [line("l1", "v1", "4", "5.00")])] });
    const { body } = await invoke(db, { seesCost: false });
    expect(costKeys(body)).toEqual([]);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.calls.some((c) => c.table === "variant_cost_corrections" || c.table === "variant_costs")).toBe(false);
  });

  it("AC4, AC6: with money.view gives invoice and landed cost per line and the newest receipt's later correction", async () => {
    const db = client(
      {
        goods_receipts: [receiptRow(1, [line("l1", "v1", "4", "5.00")]), receiptRow(2, [line("l3", "v1", "10", "4.50")])],
        variant_cost_corrections: [{ created_at: "2026-12-25T09:00:00Z" }],
      },
      { receipt_landed_costs: (args) => ((args as { p_receipt_id: string }).p_receipt_id === "r1"
        ? [{ line_id: "l1", landed_unit_cost: "5.5000" }, { line_id: "other", landed_unit_cost: "1" }]
        : [{ line_id: "l3", landed_unit_cost: "4.5000" }]) },
    );
    const { body } = await invoke(db, { seesCost: true });
    const items = body.items as Array<Record<string, unknown>>;
    expect(items[0]).toMatchObject({ cost_corrected_at: "2026-12-25T09:00:00Z", lines: [{ unit_cost: 5, landed_unit_cost: 5.5 }] });
    expect(items[1]).not.toHaveProperty("cost_corrected_at");
    expect(items[1]).toMatchObject({ lines: [{ unit_cost: 4.5, landed_unit_cost: 4.5 }] });
    expect(db.rpc.mock.calls.map((c) => c[0])).toEqual(["receipt_landed_costs", "receipt_landed_costs"]);
    const corr = db.calls.filter((c) => c.table === "variant_cost_corrections");
    expect(corr.find((c) => c.method === "in")?.args).toEqual(["variant_id", ["v1"]]);
    expect(corr.find((c) => c.method === "gt")?.args).toEqual(["created_at", "2026-12-21T08:00:00Z"]);
    expect(db.calls.some((c) => c.table === "variant_costs")).toBe(false);
    expect(body).toMatchObject({ opening_cost_min: null, opening_cost_max: null });
  });

  it("AC7: with no posted receipt and money.view gives the range of the variants' opening costs", async () => {
    const db = client({
      goods_receipts: [],
      product_variants: [{ id: "v1" }, { id: "v2" }, { id: "v3" }],
      variant_costs: [{ opening_cost: "12.5000" }, { opening_cost: "8.0000" }, { opening_cost: null }],
    }, {}, 0);
    const { body } = await invoke(db, { seesCost: true });
    expect(body).toEqual({ items: [], total: 0, opening_cost_min: 8, opening_cost_max: 12.5 });
    expect(db.calls.find((c) => c.table === "variant_costs" && c.method === "in")?.args).toEqual(["variant_id", ["v1", "v2", "v3"]]);
  });

  it("refuses an id that is not a uuid before any read", async () => {
    const db = client({});
    const { status } = await invoke(db, { seesCost: true, id: "nope" });
    expect(status).toBe(400);
    expect(db.calls).toEqual([]);
  });

  it("openingCostRange: nulls when no variant has an opening cost", () => {
    expect(openingCostRange([])).toEqual({ min: null, max: null });
    expect(openingCostRange([{ opening_cost: null }])).toEqual({ min: null, max: null });
    expect(openingCostRange([{ opening_cost: "0" }, { opening_cost: 3 }])).toEqual({ min: 0, max: 3 });
  });
});
