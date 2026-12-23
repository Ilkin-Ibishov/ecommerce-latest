import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response, Router } from "express";

// A goods receipt line grows for the same product and cost, and the receipt's page gets the costs to compare with.
// What joins what is decided in the database (supabase/tests/receipt_line_entry.test.sql); here: what the API asks
// for, what it answers, and that nobody without money.view gets a cost.
const mocks = vi.hoisted(() => ({ writeAudit: vi.fn() }));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAudit }));

import receiptLinesRouter from "../../src/routes/admin/receipt-lines";
import receiptsRouter from "../../src/routes/admin/receipts";

const V1 = "22222222-2222-4222-8222-222222222222";
const ENTRY = "33333333-3333-4333-8333-333333333333";
const SAVED = {
  id: "l1", receipt_id: "r1", variant_id: V1, quantity: 2, sort_order: 1, created_at: "2026-12-22T10:00:00Z",
  unit_cost: 15.5, previous_quantity: null as number | null, repeated: false,
};

type Role = "owner" | "seller";
async function invoke(router: Router, method: "get" | "post", path: string, role: Role, admin: unknown, body?: unknown) {
  type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }> } };
  const route = (router as unknown as { stack: Layer[] }).stack.find((l) => l.route?.path === path && l.route.methods[method])?.route;
  if (!route) throw new Error(`${method} ${path} missing`);
  let status = 200;
  let answer: unknown;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { answer = p; return this; },
  } as unknown as Response;
  const req = {
    params: { id: "r1" }, body: body ?? {}, query: {}, headers: {}, user: { id: "u1" },
    userRole: role === "owner" ? "admin" : "staff", permissions: new Set(["stock.view", "stock.manage"]),
    admin, log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  } as unknown as Request;
  await route.stack.at(-1)!.handle(req, res, vi.fn());
  return { status, body: answer as Record<string, unknown> };
}

const costKeys = (value: unknown): string[] =>
  JSON.stringify(value).match(/"[a-z_]*cost[a-z_]*":/g) ?? [];

beforeEach(() => vi.clearAllMocks());

describe("POST /admin/receipts/:id/lines", () => {
  const add = (role: Role, saved: unknown, body: Record<string, unknown> = {}, error: unknown = null) => {
    const rpc = vi.fn(async () => ({ data: saved, error }));
    return invoke(receiptLinesRouter, "post", "/admin/receipts/:id/lines", role, { rpc }, { variant_id: V1, quantity: 1, ...body })
      .then((r) => ({ ...r, rpc }));
  };

  it("sends the entry in one call; only a caller with money.view may join by cost", async () => {
    const owner = await add("owner", SAVED, { unit_cost: 15.5, sort_order: 4, entry_id: ENTRY });
    expect(owner.status).toBe(201);
    expect(owner.rpc).toHaveBeenCalledExactlyOnceWith("add_goods_receipt_line", {
      p_receipt_id: "r1", p_variant_id: V1, p_quantity: 1, p_unit_cost: 15.5, p_sort_order: 4, p_entry_id: ENTRY, p_match_cost: true,
    });
    const seller = await add("seller", SAVED, { unit_cost: 15.5, entry_id: ENTRY });
    expect(seller.rpc).toHaveBeenCalledWith("add_goods_receipt_line", expect.objectContaining({ p_match_cost: false }));
  });

  it("an older screen sends no entry id and no cost", async () => {
    const { rpc, status } = await add("owner", SAVED);
    expect(status).toBe(201);
    expect(rpc).toHaveBeenCalledWith("add_goods_receipt_line", expect.objectContaining({ p_entry_id: undefined, p_unit_cost: undefined }));
  });

  it("answers with the grown quantity, and with the cost only for money.view", async () => {
    const grown = { ...SAVED, previous_quantity: 1 };
    expect((await add("owner", grown)).body).toEqual(grown);
    const seller = await add("seller", grown);
    expect(seller.body).toMatchObject({ quantity: 2, previous_quantity: 1, repeated: false });
    expect(costKeys(seller.body)).toEqual([]);
  });

  it("audits a new line, a grown line as a change, and a repeat not at all", async () => {
    await add("owner", SAVED, { unit_cost: 15.5 });
    await add("owner", { ...SAVED, quantity: 3, previous_quantity: 2 });
    await add("owner", { ...SAVED, repeated: true });
    expect(mocks.writeAudit.mock.calls.map(([a]) => [a.action, a.details])).toEqual([
      ["add_goods_receipt_line", { receipt_id: "r1", variant_id: V1, quantity: 2, unit_cost: 15.5 }],
      ["update_goods_receipt_line", { receipt_id: "r1", previous_quantity: 2, quantity: 3 }],
    ]);
  });

  it("answers 404 for an unknown receipt and 409 for one that is no longer a draft", async () => {
    expect((await add("owner", null, {}, { code: "P0002", message: "Receipt not found" })).status).toBe(404);
    const posted = await add("owner", null, {}, { code: "ST003", message: "Receipt is posted" });
    expect([posted.status, posted.body.error]).toEqual([409, "invalid_status"]);
    expect(mocks.writeAudit).not.toHaveBeenCalled();
  });

  it("refuses an entry id that is no uuid", async () => {
    const { status, rpc } = await add("owner", SAVED, { entry_id: "scan-1" });
    expect(status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("GET /admin/receipts/:id", () => {
  const db = (status: "draft" | "posted" | "reversed", rpcError: unknown = null) => {
    const rows: Record<string, unknown> = {
      goods_receipts: {
        id: "r1", receipt_number: "GR-1", supplier_id: null, posting_date: "2026-12-22T10:00:00Z", reference_note: null, note: null,
        status, transaction_id: null, created_at: "", updated_at: "", posted_at: status === "draft" ? null : "2026-12-22T10:00:00Z",
        posted_by_user: status === "draft" ? null : { full_name: "Nigar" },
        goods_receipt_lines: [1, 2].map((n) => ({
          id: `l${n}`, receipt_id: "r1", variant_id: `v${n}`, quantity: "3.000", sort_order: n, created_at: "",
          product_variants: { id: `v${n}`, sku: `S${n}`, price: "42.00", unit_of_measure: "pcs", products: null },
        })),
      },
      goods_receipt_costs: { additional_costs: "10.00" },
      goods_receipt_line_costs: [{ line_id: "l1", unit_cost: "15.50" }],
    };
    const rpc = vi.fn(async (name: string) => ({
      error: rpcError,
      data: rpcError ? null : name === "last_purchase_costs"
        ? [{ variant_id: "v1", unit_cost: "14.00", posted_at: "2026-11-12T08:00:00Z" }]
        : [{ line_id: "l1", landed_unit_cost: "17.4018" }],
    }));
    const from = (table: string) => {
      const answer = { data: rows[table], error: null };
      const b = { select: () => b, eq: () => b, in: async () => answer, maybeSingle: async () => answer };
      return b;
    };
    return { from, rpc };
  };
  const read = async (role: Role, client: ReturnType<typeof db>) => {
    const { status, body } = await invoke(receiptsRouter, "get", "/admin/receipts/:id", role, client);
    return { status, body, lines: body.lines as Array<Record<string, unknown>> };
  };

  it("a draft carries the sale price and the last purchase cost", async () => {
    const client = db("draft");
    const { body, lines } = await read("owner", client);
    expect(lines[0]).toMatchObject({ sale_price: 42, unit_cost: 15.5, last_unit_cost: 14, last_cost_at: "2026-11-12T08:00:00Z" });
    expect(lines[1]).toMatchObject({ sale_price: 42, unit_cost: null, last_unit_cost: null, last_cost_at: null });
    expect(lines[0]).not.toHaveProperty("landed_unit_cost");
    expect(body).not.toHaveProperty("posted_by_name");
    expect(client.rpc.mock.calls).toEqual([["last_purchase_costs", { p_variant_ids: ["v1", "v2"] }]]);
  });

  it.each(["posted", "reversed"] as const)("a %s receipt carries the final cost, who confirmed it and when", async (status) => {
    const { body, lines } = await read("owner", db(status));
    expect(body).toMatchObject({ posted_by_name: "Nigar", posted_at: "2026-12-22T10:00:00Z", additional_costs: 10 });
    expect(lines.map((l) => l.landed_unit_cost)).toEqual([17.4018, null]);
    expect(lines[0]).not.toHaveProperty("last_unit_cost");
  });

  it.each(["draft", "posted"] as const)("without money.view a %s receipt has no cost key and asks for none", async (status) => {
    const client = db(status);
    const { body, lines } = await read("seller", client);
    expect(costKeys(body)).toEqual([]);
    expect(lines[0]!.sale_price).toBe(42);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("a failed cost read is an error, not a receipt without costs", async () => {
    expect((await read("owner", db("draft", { code: "42501", message: "permission denied" }))).status).toBe(500);
  });
});
