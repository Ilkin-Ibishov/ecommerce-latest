import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";

/**
 * S3 freeze cost through Express (docs/archive/tasks/s3-freeze-cost.md, criteria 1, 7, 8 and 11). Needs the API server.
 * The database rules themselves are proved in supabase/tests/s3_freeze_cost.test.sql.
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
const BASE = `${ORIGIN}/api`;
const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
  auth: { persistSession: false },
});

let owner: AuthSession;
let seller: AuthSession;
let variantId: string;
let productId: string;

const call = (session: AuthSession, method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const setRole = async (session: AuthSession, role: string) => {
  const { error } = await db.from("users").update({ role }).eq("id", session.userId);
  if (error) throw new Error(`set role ${role}: ${error.message}`);
};

const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function costOf(id: string): Promise<number> {
  const { data, error } = await db.from("variant_costs").select("cost_price").eq("variant_id", id).single();
  if (error || !data) throw new Error(`variant cost: ${error?.message}`);
  return Number(data.cost_price);
}

async function draftReceiptWithLine(session: AuthSession, quantity: number, unitCost: number): Promise<{ receiptId: string; lineBody: unknown }> {
  const created = await call(session, "POST", "/admin/receipts", { note: "S3 test" });
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const line = await call(session, "POST", `/admin/receipts/${id}/lines`, { variant_id: variantId, quantity, unit_cost: unitCost });
  expect(line.status).toBe(201);
  return { receiptId: id, lineBody: await line.json() };
}

beforeAll(async () => {
  [owner, seller] = await Promise.all([0, 1].map(() => loginTestUser(ORIGIN, generatePhone())));
  await setRole(owner, "admin");
  await setRole(seller, "staff");
  variantId = await createStockedVariant(db, owner.userId, 5, 10);
  const { data } = await db.from("product_variants").select("product_id").eq("id", variantId).single();
  productId = data!.product_id;
});

afterAll(async () => {
  for (const s of [owner, seller]) {
    if (!s) continue;
    await db.from("users").update({ role: "customer" }).eq("id", s.userId);
    await cleanupTestUser(s.userId);
  }
});

describe("S3 freeze cost", () => {
  it("AC1: a new variant needs a cost; 0 needs the free tick", async () => {
    const base = { price: 12, initial_quantity: 0 };
    const missing = await call(owner, "POST", `/admin/products/${productId}/variants`, { ...base, sku: `S3-A-${stamp()}` });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: "cost_required" });

    const zero = await call(owner, "POST", `/admin/products/${productId}/variants`, { ...base, sku: `S3-B-${stamp()}`, cost_price: 0 });
    expect(zero.status).toBe(400);
    expect(await zero.json()).toMatchObject({ error: "cost_free_tick_required" });

    const free = await call(owner, "POST", `/admin/products/${productId}/variants`, { ...base, sku: `S3-C-${stamp()}`, cost_price: 0, cost_is_free: true });
    expect(free.status).toBe(201);

    const priced = await call(owner, "POST", `/admin/products/${productId}/variants`, {
      ...base, sku: `S3-D-${stamp()}`, cost_price: 6.5, initial_quantity: 3,
    });
    expect(priced.status).toBe(201);
    const { id } = (await priced.json()) as { id: string };
    expect(await costOf(id)).toBe(6.5);
    const { data: mv } = await db.from("stock_movements").select("id").eq("variant_id", id).single();
    const { data: mvCost } = await db.from("stock_movement_costs").select("unit_cost").eq("movement_id", mv!.id);
    expect(Number(mvCost![0].unit_cost)).toBe(6.5);
  });

  it("AC1: a new product without a cost is refused and nothing is saved", async () => {
    const slug = `s3-no-cost-${stamp()}`;
    const res = await call(owner, "POST", "/admin/products", {
      slug, price: 9, translations: [{ lang_code: "az", title: "S3 xərcsiz məhsul" }],
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "cost_required" });
    const { data } = await db.from("products").select("id").eq("slug", slug);
    expect(data).toEqual([]);
  });

  it("AC7: the owner corrects a cost with a note; a seller gets 403", async () => {
    const before = await costOf(variantId);
    const denied = await call(seller, "PATCH", `/admin/variants/${variantId}`, { cost_price: before + 1 });
    expect(denied.status).toBe(403);
    expect(await costOf(variantId)).toBe(before);

    const ok = await call(owner, "PATCH", `/admin/variants/${variantId}`, { cost_price: 7.25, cost_note: "supplier invoice was wrong" });
    expect(ok.status).toBe(200);
    expect(await costOf(variantId)).toBe(7.25);
    const { data: rec } = await db.from("variant_cost_corrections")
      .select("old_cost, new_cost, note, actor_id").eq("variant_id", variantId);
    expect(rec).toHaveLength(1);
    expect(rec![0]).toMatchObject({ note: "supplier invoice was wrong", actor_id: owner.userId });
    expect(Number(rec![0].new_cost)).toBe(7.25);

    // Saving the same cost again writes no second correction.
    const same = await call(owner, "PATCH", `/admin/variants/${variantId}`, { cost_price: 7.25 });
    expect(same.status).toBe(200);
    const { data: again } = await db.from("variant_cost_corrections").select("id").eq("variant_id", variantId);
    expect(again).toHaveLength(1);
  });

  it("AC11: a seller's invoice cost is saved but never answered back; a seller posts but cannot cancel", async () => {
    const { receiptId, lineBody } = await draftReceiptWithLine(seller, 4, 8);
    expect(lineBody).not.toHaveProperty("unit_cost");
    const { data: lines } = await db.from("goods_receipt_lines").select("id").eq("receipt_id", receiptId);
    const { data: kept } = await db.from("goods_receipt_line_costs").select("unit_cost").eq("line_id", lines![0].id);
    expect(Number(kept![0].unit_cost)).toBe(8);
    // The seller's receipt answers no cost key at all, not even whether a line has one (S2).
    const detail = await (await call(seller, "GET", `/admin/receipts/${receiptId}`)).json();
    expect(JSON.stringify(detail)).not.toMatch(/cost/i);

    const posted = await call(seller, "POST", `/admin/receipts/${receiptId}/post`);
    expect(posted.status).toBe(200);
    const reverse = await call(seller, "POST", `/admin/receipts/${receiptId}/reverse`, { reason: "wrong supplier" });
    expect(reverse.status).toBe(403);
  });

  it("AC8: cancelling a receipt whose units are partly sold is refused with the short items", async () => {
    const { receiptId } = await draftReceiptWithLine(owner, 2, 5);
    expect((await call(owner, "POST", `/admin/receipts/${receiptId}/post`)).status).toBe(200);
    const { data: v } = await db.from("product_variants").select("on_hand").eq("id", variantId).single();
    // Take stock below the receipt's 2 units with a write-off.
    const { error } = await db.from("stock_movements").insert({
      variant_id: variantId, quantity_delta: -(Number(v!.on_hand) - 1), reason: "damage_write_off",
      reference_type: "manual", actor_id: owner.userId,
    });
    expect(error).toBeNull();
    const res = await call(owner, "POST", `/admin/receipts/${receiptId}/reverse`, { reason: "test" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "insufficient_stock", code: "ST008" });
    const { data: rec } = await db.from("goods_receipts").select("status").eq("id", receiptId).single();
    expect(rec!.status).toBe("posted");
  });

  it("AC8: once any unit went out after a receipt, its cancel is refused and points to a cost correction", async () => {
    const { receiptId } = await draftReceiptWithLine(owner, 3, 5);
    expect((await call(owner, "POST", `/admin/receipts/${receiptId}/post`)).status).toBe(200);
    const { error } = await db.from("stock_movements").insert({
      variant_id: variantId, quantity_delta: -1, reason: "damage_write_off",
      reference_type: "manual", actor_id: owner.userId,
    });
    expect(error).toBeNull();
    const res = await call(owner, "POST", `/admin/receipts/${receiptId}/reverse`, { reason: "wrong price" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "receipt_goods_moved_out", code: "ST063" });
    const { data: rec } = await db.from("goods_receipts").select("status").eq("id", receiptId).single();
    expect(rec!.status).toBe("posted");
  });
});
