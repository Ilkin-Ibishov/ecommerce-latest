import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { serviceClient } from "./helpers/store.js";
import { readJson, type JsonObject } from "./helpers/http.js";

/**
 * S4 WP3 through Express (AC 17, 20, 21 and #321): nobody types a posting date, a full count needs the
 * owner's confirm of its "set to 0" list, units in need a cost, a write-off needs a reason, and the loss
 * report is the owner's. The ledger itself is proven in supabase/tests/s4_stocktake*.test.sql and
 * s4_loss_report.test.sql. A full count is never posted here: in the shared store it would zero other
 * tests' items. Needs the API server (CI integration-e2e).
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api`;
const db = serviceClient();

let session: AuthSession;

const call = (method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const setRole = (role: string) => db.from("users").update({ role }).eq("id", session.userId);

/** A variant with `onHand` units. With a cost it gets an opening cost first (#321: stock comes in at a known cost). */
async function variant(onHand: number, cost: number | null): Promise<string> {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const { data: product, error: pErr } = await db
    .from("products").insert({ slug: `fixture-s4wp3-${stamp}`, price: 10, stock: 0, sort_order: 1_000_000 }).select("id").single();
  if (pErr || !product) throw new Error(`product: ${pErr?.message}`);
  await db.from("product_translations").insert({ product_id: product.id, lang_code: "az", title: `Test məhsulu ${stamp}` });
  const { data: v, error: vErr } = await db
    .from("product_variants").insert({ product_id: product.id, sku: `FIX-WP3-${stamp}`, price: 10, on_hand: 0, is_default: true }).select("id").single();
  if (vErr || !v) throw new Error(`variant: ${vErr?.message}`);
  if (cost !== null) {
    const { error } = await db.rpc("set_opening_cost", { p_variant_id: v.id, p_cost: cost, p_is_free: false });
    if (error) throw new Error(`opening cost: ${error.message}`);
  }
  if (onHand > 0) {
    const { error } = await db.from("stock_movements").insert({
      variant_id: v.id, quantity_delta: onHand, reason: "opening_balance", reference_type: "manual", actor_id: session.userId,
    });
    if (error) throw new Error(`opening balance: ${error.message}`);
  }
  return v.id;
}

async function draft(isFull: boolean, lines: Array<[string, number]>): Promise<string> {
  const res = await call("POST", "/admin/stocktakes", { title: `WP3 ${Date.now()}`, is_full: isFull });
  expect(res.status).toBe(201);
  const id = (await readJson(res)).id as string;
  for (const [variant_id, counted_quantity] of lines) {
    expect((await call("POST", `/admin/stocktakes/${id}/lines`, { variant_id, counted_quantity })).status).toBe(201);
  }
  return id;
}

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
});

afterAll(async () => {
  if (!session) return;
  await setRole("customer");
  await cleanupTestUser(session.userId);
});

describe("S4 counts, write-offs and the loss report through the API", () => {
  it("AC17: a posting date in the body is refused on create and on edit", async () => {
    await setRole("admin");
    const created = await call("POST", "/admin/stocktakes", { title: "WP3 dated", posting_date: "2026-01-01" });
    expect(created.status).toBe(400);
    expect(await readJson(created)).toMatchObject({ error: "posting_date_not_allowed" });
    const id = await draft(false, []);
    const patched = await call("PATCH", `/admin/stocktakes/${id}`, { posting_date: "2026-01-01" });
    expect(patched.status).toBe(400);
    expect(await readJson(patched)).toMatchObject({ error: "posting_date_not_allowed" });
    expect((await call("DELETE", `/admin/stocktakes/${id}`)).status).toBeLessThan(300);
  });

  it("AC20: a full count lists what it sets to 0 and posts only on the owner's confirm of that list", async () => {
    await setRole("admin");
    const counted = await variant(3, 5);
    const missed = await variant(2, 5);
    const id = await draft(true, [[counted, 3]]);
    const list = await call("GET", `/admin/stocktakes/${id}/uncounted`);
    expect(list.status).toBe(200);
    const items = (await readJson(list)).items as Array<{ variant_id: string; on_hand: number; title: string | null }>;
    expect(items.find((i) => i.variant_id === missed)).toMatchObject({ on_hand: 2 });
    expect(items.find((i) => i.variant_id === counted)).toBeUndefined();

    const refused = await call("POST", `/admin/stocktakes/${id}/post`, { confirmed_uncounted: [] });
    expect(refused.status).toBe(409);
    const body = await readJson<{ items: Array<{ variant_id: string }> }>(refused);
    expect(body).toMatchObject({ error: "uncounted_not_confirmed", code: "ST082" });
    expect(body.items.map((i: { variant_id: string }) => i.variant_id)).toContain(missed);
    expect((await call("POST", `/admin/stocktakes/${id}/post`, { confirmed_uncounted: "x" })).status).toBe(400);

    await setRole("staff");
    expect((await call("GET", `/admin/stocktakes/${id}/uncounted`)).status).toBe(403);
    await setRole("admin");
    expect((await call("DELETE", `/admin/stocktakes/${id}`)).status).toBeLessThan(300);
  });

  it("#321: a count up of an item with no cost is refused and names the item", async () => {
    await setRole("admin");
    const noCost = await variant(0, null);
    const id = await draft(false, [[noCost, 2]]);
    const res = await call("POST", `/admin/stocktakes/${id}/post`, {});
    expect(res.status).toBe(400);
    const body = await readJson(res);
    expect(body).toMatchObject({ error: "cost_required", code: "ST060" });
    expect(body.items).toEqual([expect.objectContaining({ variant_id: noCost })]);
    const st = await call("GET", `/admin/stocktakes/${id}`);
    expect((await readJson<{ stocktake: { status: string } }>(st)).stocktake.status).toBe("draft");
    expect((await call("DELETE", `/admin/stocktakes/${id}`)).status).toBeLessThan(300);
  });

  it("#321 and §6: an adjustment in needs a cost; a write-off needs one of the six reasons", async () => {
    await setRole("admin");
    const noCost = await variant(0, null);
    const added = await call("POST", "/admin/stock/adjust", { variant_id: noCost, quantity_delta: 1, reason: "manual_adjustment" });
    expect(added.status).toBe(400);
    expect(await readJson(added)).toMatchObject({ error: "cost_required", code: "ST060", items: [{ variant_id: noCost }] });

    const v = await variant(4, 5);
    const bare = await call("POST", "/admin/stock/adjust", { variant_id: v, quantity_delta: -1, reason: "damage_write_off" });
    expect(bare.status).toBe(400);
    expect(await readJson(bare)).toMatchObject({ error: "write_off_reason_required" });
    const theft = await call("POST", "/admin/stock/adjust", {
      variant_id: v, quantity_delta: -1, reason: "damage_write_off", write_off_reason: "theft",
    });
    expect(theft.status).toBe(400);
    const ok = await call("POST", "/admin/stock/adjust", {
      variant_id: v, quantity_delta: -1, reason: "damage_write_off", write_off_reason: "expired", note: " old batch ",
    });
    expect(ok.status).toBe(200);
    const { data: mv } = await db.from("stock_movements").select("note").eq("variant_id", v).eq("reason", "damage_write_off").single();
    expect(mv?.note).toBe("expired: old batch");

    const report = await call("GET", "/admin/reports/losses");
    expect(report.status).toBe(200);
    const r = await readJson<{ from: string; to: string; rows: JsonObject[] }>(report);
    expect(r.from <= r.to).toBe(true);
    expect(r.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ actor_id: session.userId, kind: "write_off", reason: "expired", value: expect.any(Number) }),
    ]));
  });

  it("#321 and §6: the product list's quick stock edit needs a cost to add and a reason to write off", async () => {
    await setRole("admin");
    const productOf = async (variantId: string): Promise<string> => {
      const { data } = await db.from("product_variants").select("product_id").eq("id", variantId).single();
      return data!.product_id as string;
    };
    const noCost = await productOf(await variant(0, null));
    const up = await call("PATCH", `/admin/products/${noCost}/stock`, { stock: 2, reason: "manual_adjustment" });
    expect(up.status).toBe(400);
    expect(await readJson(up)).toMatchObject({ error: "cost_required", code: "ST060" });

    const v = await variant(4, 5);
    const p = await productOf(v);
    const bare = await call("PATCH", `/admin/products/${p}/stock`, { stock: 3, reason: "damage_write_off" });
    expect(await readJson(bare)).toMatchObject({ error: "write_off_reason_required" });
    const ok = await call("PATCH", `/admin/products/${p}/stock`, { stock: 3, reason: "damage_write_off", write_off_reason: "decor" });
    expect(ok.status).toBe(200);
    const { data: mv } = await db.from("stock_movements").select("note, quantity_delta").eq("variant_id", v).eq("reason", "damage_write_off").single();
    expect(mv).toMatchObject({ note: "decor", quantity_delta: -1 });
  });

  it("AC21: the loss report is the owner's and takes real dates only", async () => {
    await setRole("admin");
    expect((await call("GET", "/admin/reports/losses?from=2026-01-05&to=2026-01-11")).status).toBe(200);
    expect((await call("GET", "/admin/reports/losses?from=2026-01-11&to=2026-01-05")).status).toBe(400);
    expect((await call("GET", "/admin/reports/losses?from=2026-02-30&to=2026-03-01")).status).toBe(400);
    expect((await call("GET", "/admin/reports/losses?from=yesterday")).status).toBe(400);
    await setRole("staff");
    expect((await call("GET", "/admin/reports/losses")).status).toBe(403);
  });
});
