import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";
import { DEFAULT_STORE_ID, serviceClient } from "./helpers/store.js";
import { readJson, type JsonObject } from "./helpers/http.js";

/**
 * A discount on one till line, through Express: priced by lib/counter-pricing, checked and stored by post_counter_sale,
 * listed for the owner. The limit's edge cases and the refusals are in supabase/tests/till_line_discount.test.sql.
 * Needs the API server (CI integration-e2e).
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api`;
const db = serviceClient();

let session: AuthSession;
let vase: string;
let candle: string;
let savedSettings: Record<string, unknown> | null = null;

const call = (method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const setRole = (role: string) => db.from("users").update({ role }).eq("id", session.userId);
// Vase 1 x 100.00 and candle 3 x 10.00 with 10% off the candle line.
const cart = (saleDiscount: number, total: number) => ({
  id: randomUUID(), sold_at: new Date().toISOString(), owner_discount: saleDiscount, displayed_total: total,
  payments: [{ method: "cash", amount: total }],
  lines: [
    { variant_id: vase, quantity: 1, charged_unit_price: 100 },
    { variant_id: candle, quantity: 3, charged_unit_price: 10, discount_type: "percent", discount_value: 10 },
  ],
});
const post = async (body: unknown) => {
  const res = await call("POST", "/admin/counter/sales", body);
  return { status: res.status, json: await readJson(res) };
};

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
  vase = await createStockedVariant(db, session.userId, 50, 100);
  candle = await createStockedVariant(db, session.userId, 50, 10);
  savedSettings = (await db.from("counter_settings").select("*").maybeSingle()).data;
  await setRole("admin");
  expect((await call("PUT", "/admin/counter/settings", {
    discount_limit_pct: 10, allow_above_list: true, above_list_max_pct: null, debt_default_limit: 100,
    debt_overdue_days: 30, debt_cap_enabled: false, debt_cap_amount: 1000, card_to_card_label: null,
  })).status).toBe(200);
});

afterAll(async () => {
  if (!session) return;
  if (savedSettings) await db.from("counter_settings").upsert(savedSettings);
  else await db.from("counter_settings").delete().eq("store_id", DEFAULT_STORE_ID);
  await setRole("customer");
  await cleanupTestUser(session.userId);
});

describe("till line discount", () => {
  it("a seller's sale within the limit posts, is stored as typed, and a resend returns the same sale", async () => {
    await setRole("staff");
    const body = cart(7, 120);
    expect(await post(body)).toMatchObject({ status: 201, json: { status: "posted", total_amount: 120 } });
    expect(await post(body)).toMatchObject({ status: 200, json: { id: body.id, replayed: true } });
    const receipt = await readJson<{ lines: JsonObject[] }>(await call("GET", `/admin/counter/sales/${body.id}`));
    expect(receipt.lines[0]).toMatchObject({ discount_type: null, line_discount: 0, net_line_total: 94.49 });
    expect(receipt.lines[1]).toMatchObject({ discount_type: "percent", discount_value: 10, line_discount: 3, net_line_total: 25.51 });
  });

  it("exactly at the limit posts; 0.01 above it waits for the owner", async () => {
    await setRole("staff");
    expect((await post(cart(10, 117))).json).toMatchObject({ status: "posted" });
    expect((await post(cart(10.01, 116.99))).json).toMatchObject({ status: "needs_owner", approval_reasons: ["discount_limit"] });
  });

  it("a bad discount and half a pair are refused by the database, and nothing is recorded", async () => {
    await setRole("admin");
    const line = { variant_id: candle, quantity: 3, charged_unit_price: 10 };
    const one = (over: Record<string, unknown>) => ({ ...cart(0, 30), lines: [{ ...line, ...over }] });
    for (const over of [{ discount_type: "percent", discount_value: 100.01 }, { discount_type: "amount", discount_value: 30.01 }, { discount_value: 5 }]) {
      const body = one(over);
      expect(await post(body)).toMatchObject({ status: 400, json: { error: "invalid_line_discount" } });
      expect((await call("GET", `/admin/counter/sales/${body.id}`)).status).toBe(404);
    }
  });

  it("the owner's list carries the discounted line, a seller's list carries no lines, and it is not a flag", async () => {
    await setRole("staff");
    const body = cart(0, 127);
    await post(body);
    type Listed = { id: string; counter_sale_lines?: { line_no: number; line_discount: number }[] };
    const listed = async () => ((await readJson(await call("GET", "/admin/counter/sales?limit=50"))).items as Listed[])
      .find((s) => s.id === body.id);
    expect(await listed()).toBeDefined();
    expect(await listed()).not.toHaveProperty("counter_sale_lines");
    await setRole("admin");
    expect((await listed())?.counter_sale_lines).toMatchObject([
      { line_no: 2, discount_type: "percent", discount_value: 10, line_discount: 3, price_mismatch: false },
    ]);
    const flagged = await readJson<{ lines: Array<{ sale_id: string }> }>(await call("GET", "/admin/counter/flagged"));
    expect(flagged.lines.filter((l: { sale_id: string }) => l.sale_id === body.id)).toEqual([]);
  });
});
