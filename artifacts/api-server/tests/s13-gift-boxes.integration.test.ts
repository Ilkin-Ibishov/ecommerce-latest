import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";
import { serviceClient } from "./helpers/store.js";
import { readJson, type JsonObject } from "./helpers/http.js";

/**
 * S13 gift boxes through Express (docs/archive/tasks/s13-gift-boxes.md): roles on every route, planning with short parts,
 * confirming (idempotent, no cost for a seller), breaking, closing, and selling a box at the till. Needs the API server
 * (CI integration-e2e). Ledger rows stay in the test project; the box is pushed to the end of the storefront list.
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api`;
const db = serviceClient();

let session: AuthSession;
let partA: string;
let partB: string;
let boxId: string;
let boxVariant: string;

const call = (method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const setRole = (role: string) => db.from("users").update({ role }).eq("id", session.userId);
const boxBody = (price = 20) => ({ name: `Test qutusu ${Date.now()}`, price, parts: [{ variant_id: partA, quantity: 1 }, { variant_id: partB, quantity: 2 }] });

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
  partA = await createStockedVariant(db, session.userId, 10, 8);
  partB = await createStockedVariant(db, session.userId, 10, 7);
});

afterAll(async () => {
  if (!session) return;
  await setRole("customer");
  await cleanupTestUser(session.userId);
});

describe("S13 gift boxes", () => {
  it("only the owner creates a box; a seller reads it without cost", async () => {
    await setRole("staff");
    expect((await call("POST", "/admin/gift-boxes", boxBody())).status).toBe(403);
    await setRole("admin");
    expect((await call("POST", "/admin/gift-boxes", { ...boxBody(), parts: [{ variant_id: partA, quantity: 1 }] })).status).toBe(400);
    const res = await call("POST", "/admin/gift-boxes", boxBody());
    expect(res.status).toBe(201);
    boxId = (await readJson<{ id: string }>(res)).id;
    await db.from("products").update({ sort_order: 1_000_000 }).eq("id", boxId);
    const owner = await readJson<{ variant_id: string }>(await call("GET", `/admin/gift-boxes/${boxId}`));
    boxVariant = owner.variant_id;
    expect(owner).toMatchObject({ price: 20, on_hand: 0, bought_separately: 22, saving: 2, max_boxes: 5 });
    expect(owner).toHaveProperty("avg_cost");
    await setRole("staff");
    const seller = await readJson<{ parts: JsonObject[] }>(await call("GET", `/admin/gift-boxes/${boxId}`));
    expect(seller).not.toHaveProperty("avg_cost");
    expect(seller.parts[0]).not.toHaveProperty("avg_cost");
  });

  it("planning more than the parts allow is refused with the most possible", async () => {
    await setRole("staff");
    expect((await call("POST", `/admin/gift-boxes/${boxId}/batches`, { planned: 2 })).status).toBe(403);
    await setRole("admin");
    const short = await call("POST", `/admin/gift-boxes/${boxId}/batches`, { planned: 6 });
    expect(short.status).toBe(409);
    expect(await readJson(short)).toMatchObject({ error: "parts_short", code: "ST132", max_boxes: 5 });
  });

  it("a batch holds parts; a seller confirms boxes once per key; the owner breaks and closes", async () => {
    await setRole("admin");
    const planned = await call("POST", `/admin/gift-boxes/${boxId}/batches`, { planned: 3 });
    expect(planned.status).toBe(201);
    const batch = await readJson(planned);
    const detail = await readJson<{ max_boxes: number; batches: JsonObject[] }>(await call("GET", `/admin/gift-boxes/${boxId}`));
    expect(detail.max_boxes).toBe(2);
    expect(detail.batches[0]).toMatchObject({ id: batch.id, possible: 3 });

    await setRole("staff");
    const key = randomUUID();
    const first = await call("POST", `/admin/assembly-batches/${batch.id}/confirm`, { boxes: 2, idempotency_key: key });
    expect(first.status).toBe(200);
    expect(await readJson(first)).not.toHaveProperty("unit_cost");
    expect((await call("POST", `/admin/assembly-batches/${batch.id}/confirm`, { boxes: 2, idempotency_key: key })).status).toBe(200);
    const over = await call("POST", `/admin/assembly-batches/${batch.id}/confirm`, { boxes: 2, idempotency_key: randomUUID() });
    expect((await readJson(over)).error).toBe("more_than_batch_holds");
    expect((await call("POST", `/admin/assembly-batches/${batch.id}/close`)).status).toBe(403);
    expect((await call("POST", `/admin/gift-boxes/${boxId}/break`, { boxes: 1 })).status).toBe(403);

    await setRole("admin");
    const after = await readJson(await call("GET", `/admin/gift-boxes/${boxId}`));
    expect(after).toMatchObject({ on_hand: 2, avg_cost: 3 });
    expect((await call("POST", `/admin/assembly-batches/${batch.id}/cancel`)).status).toBe(409);
    const broken = await call("POST", `/admin/gift-boxes/${boxId}/break`, { boxes: 1 });
    expect(broken.status).toBe(200);
    expect(await readJson(broken)).toMatchObject({ boxes: 1, loss: 0 });
    expect((await call("POST", `/admin/assembly-batches/${batch.id}/close`)).status).toBe(200);
    const closed = await readJson(await call("GET", `/admin/gift-boxes/${boxId}`));
    expect(closed.batches).toHaveLength(0);
    expect(closed).toMatchObject({ on_hand: 1, max_boxes: 4 });
  });

  it("the till sells a box with its parts listed; a seller cannot cut its price", async () => {
    await setRole("staff");
    const { name } = await readJson<{ name: string }>(await call("GET", `/admin/gift-boxes/${boxId}`));
    const lookup = await readJson<{ items: Array<{ variant_id: string; box_parts: unknown[] }> }>(
      await call("GET", `/admin/counter/lookup?q=${encodeURIComponent(name)}`),
    );
    const item = lookup.items.find((i) => i.variant_id === boxVariant);
    expect(item?.box_parts).toHaveLength(2);
    const sale = (price: number) => ({
      id: randomUUID(), sold_at: new Date().toISOString(), displayed_total: price, payment_method: "cash",
      lines: [{ variant_id: boxVariant, quantity: 1, charged_unit_price: price }],
    });
    const cut = await call("POST", "/admin/counter/sales", sale(18));
    expect((await readJson(cut)).error).toBe("box_below_price");
    const body = sale(20);
    const sold = await call("POST", "/admin/counter/sales", body);
    expect(sold.status).toBe(201);
    const receipt = await readJson<{ lines: Array<{ parts: Array<{ quantity: number }> }> }>(await call("GET", `/admin/counter/sales/${body.id}`));
    expect(receipt.lines[0].parts.map((p) => p.quantity)).toEqual([1, 2]);
    const none = await call("POST", "/admin/counter/sales", sale(20));
    expect((await readJson(none)).error).toBe("box_out_of_stock");
  });

  it("an online coupon takes its share only from the lines that are not boxes", async () => {
    const code = `S13BOX${Date.now() % 1_000_000}`;
    const { data: coupon, error } = await db.from("coupons").insert({
      code, discount_type: "percentage", discount_value: 10, is_active: true, used_count: 0,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    }).select("id").single();
    expect(error).toBeNull();
    try {
      const { data: part } = await db.from("product_variants").select("product_id").eq("id", partA).single();
      const res = await fetch(`${BASE}/coupons/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, subtotal: 40, items: [{ product_id: boxId, line_total: 20 }, { product_id: part!.product_id, line_total: 20 }] }),
      });
      expect(res.status).toBe(200);
      expect((await readJson(res)).discount_amount).toBe(2);
    } finally {
      await db.from("coupons").delete().eq("id", coupon!.id);
    }
  });
});
