import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";

/**
 * S6 till payments through Express (docs/archive/tasks/s6-till-payments.md): split legs, till customers and debt, a seller's
 * sale held for the owner and withdrawn, repayments, write-offs and the till's limits. Needs the API server (CI
 * integration-e2e). The test project keeps every sale, so each test pays off the debt it makes, and the store's
 * till settings are put back as they were.
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api`;
const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } }, auth: { persistSession: false } });

let session: AuthSession;
let variantId: string;
let savedSettings: Record<string, unknown> | null = null;

const call = (method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const setRole = (role: string) => db.from("users").update({ role }).eq("id", session.userId);
const saleBody = (overrides: Record<string, unknown> = {}) => ({
  id: randomUUID(), sold_at: new Date().toISOString(), displayed_total: 20,
  lines: [{ variant_id: variantId, quantity: 2, charged_unit_price: 10 }], ...overrides,
});
const newCustomer = async () => {
  const res = await call("POST", "/admin/counter/customers", { name: "Test müştəri", phone: generatePhone() });
  expect(res.status).toBe(201);
  return (await res.json()).customer_id as string;
};
const settingsBody = (over: Record<string, unknown> = {}) => ({
  discount_limit_pct: 10, allow_above_list: true, above_list_max_pct: null, debt_default_limit: 100,
  debt_overdue_days: 30, debt_cap_enabled: false, debt_cap_amount: 1000, card_to_card_label: null, ...over,
});

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
  variantId = await createStockedVariant(db, session.userId, 200, 10);
  const { data } = await db.from("counter_settings").select("*").maybeSingle();
  savedSettings = data;
  // Debt other runs left open must not reach the cap here; the cap test switches it on itself.
  await setRole("admin");
  expect((await call("PUT", "/admin/counter/settings", settingsBody())).status).toBe(200);
});

afterAll(async () => {
  if (!session) return;
  if (savedSettings) await db.from("counter_settings").upsert(savedSettings);
  else await db.from("counter_settings").delete().eq("store_id", "00000000-0000-4000-8000-000000000001");
  await setRole("customer");
  await cleanupTestUser(session.userId);
});

describe("S6 till payments", () => {
  it("a split sale keeps its legs and the header says split", async () => {
    await setRole("staff");
    const body = saleBody({ payments: [{ method: "cash", amount: 12 }, { method: "card_to_card", amount: 8 }] });
    const res = await call("POST", "/admin/counter/sales", body);
    expect(res.status).toBe(201);
    const sale = await res.json();
    expect(sale.status).toBe("posted");
    expect(sale.payments).toEqual([{ method: "card_to_card", amount: 8 }, { method: "cash", amount: 12 }]);
    const bad = await call("POST", "/admin/counter/sales", saleBody({ payments: [{ method: "cash", amount: 5 }] }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe("invalid_payments");
  });

  it("debt needs a customer; a seller's debt within the limit posts and is repaid", async () => {
    await setRole("staff");
    const noCustomer = await call("POST", "/admin/counter/sales", saleBody({ payments: [{ method: "debt", amount: 20 }] }));
    expect((await noCustomer.json()).error).toBe("customer_required");
    const customer = await newCustomer();
    const body = saleBody({ customer_id: customer, payments: [{ method: "cash", amount: 5 }, { method: "debt", amount: 15 }] });
    expect((await (await call("POST", "/admin/counter/sales", body)).json()).status).toBe("posted");
    const card = await (await call("GET", `/admin/counter/customers/${customer}`)).json();
    expect(card).toMatchObject({ balance: 15, effective_limit: 100 });
    expect(card.sales).toHaveLength(1);
    const over = await call("POST", `/admin/counter/customers/${customer}/repayments`, { amount: 16, method: "cash" });
    expect((await over.json()).error).toBe("invalid_debt_amount");
    const paid = await call("POST", `/admin/counter/customers/${customer}/repayments`, { amount: 15, method: "card" });
    expect(paid.status).toBe(201);
    expect((await paid.json()).balance).toBe(0);
  });

  it("above the limit a seller's sale waits; the seller withdraws it; the owner approves another", async () => {
    await setRole("staff");
    const customer = await newCustomer();
    const big = () => saleBody({ customer_id: customer, displayed_total: 120,
      lines: [{ variant_id: variantId, quantity: 12, charged_unit_price: 10 }], payments: [{ method: "debt", amount: 120 }] });
    const held = await (await call("POST", "/admin/counter/sales", big())).json();
    expect(held).toMatchObject({ status: "needs_owner", needs_owner_reason: "approval", approval_reasons: ["debt_limit"] });
    const withdrawn = await call("POST", `/admin/counter/sales/${held.id}/withdraw`);
    expect(withdrawn.status).toBe(200);
    expect((await withdrawn.json()).status).toBe("voided");

    const held2 = await (await call("POST", "/admin/counter/sales", big())).json();
    // One session plays both roles here, so "only the seller who rang it up may withdraw" is checked in pgTAP (ST016).
    await setRole("admin");
    const approved = await call("POST", `/admin/counter/sales/${held2.id}/post-pending`);
    expect((await approved.json()).status).toBe("posted");
    const debts = await (await call("GET", "/admin/counter/debts")).json();
    expect(debts.items.find((d: { customer_id: string }) => d.customer_id === customer)).toMatchObject({ balance: 120 });

    await setRole("staff");
    expect((await call("POST", `/admin/counter/customers/${customer}/write-offs`, { amount: 20, reason: "x" })).status).toBe(403);
    await setRole("admin");
    const off = await call("POST", `/admin/counter/customers/${customer}/write-offs`, { amount: 120, reason: "Test" });
    const offBody = await off.json();
    expect(offBody.balance).toBe(0);

    // Audit M1: the owner reverses the write-off once, with a reason; a seller cannot.
    const path = `/admin/counter/debt-entries/${offBody.entry_id}/reverse`;
    expect((await call("POST", path, { reason: " " })).status).toBe(400);
    await setRole("staff");
    expect((await call("POST", path, { reason: "typo" })).status).toBe(403);
    await setRole("admin");
    const back = await call("POST", path, { reason: "typo" });
    expect(back.status).toBe(201);
    expect((await back.json()).balance).toBe(120);
    expect((await (await call("POST", path, { reason: "again" })).json()).error).toBe("debt_entry_not_reversible");
  });

  it("a seller's discount above the limit waits for the owner; a raise beyond the setting is refused", async () => {
    await setRole("staff");
    const discounted = await (await call("POST", "/admin/counter/sales", saleBody({ owner_discount: 5, displayed_total: 15, payment_method: "cash" }))).json();
    expect(discounted).toMatchObject({ status: "needs_owner", approval_reasons: ["discount_limit"], total_amount: 15 });
    expect((await call("POST", `/admin/counter/sales/${discounted.id}/withdraw`)).status).toBe(200);
    expect((await call("PUT", "/admin/counter/settings", settingsBody({ allow_above_list: false }))).status).toBe(403);
    await setRole("admin");
    expect((await call("PUT", "/admin/counter/settings", settingsBody({ allow_above_list: false }))).status).toBe(200);
    await setRole("staff");
    const raised = await call("POST", "/admin/counter/sales", saleBody({ payment_method: "cash", displayed_total: 22,
      lines: [{ variant_id: variantId, quantity: 2, charged_unit_price: 11 }] }));
    expect((await raised.json()).error).toBe("price_raise_not_allowed");
    await setRole("admin");
    expect((await call("PUT", "/admin/counter/settings", settingsBody())).status).toBe(200);
  });

  it("only the owner changes a customer's limit, and it is logged with the old and new value", async () => {
    await setRole("staff");
    const customer = await newCustomer();
    expect((await call("PATCH", `/admin/counter/customers/${customer}/limit`, { debt_limit: 50 })).status).toBe(403);
    await setRole("admin");
    const res = await call("PATCH", `/admin/counter/customers/${customer}/limit`, { debt_limit: 50 });
    expect((await res.json()).effective_limit).toBe(50);
    // The audit row is written after the response; wait for it a little.
    let changes: unknown = null;
    for (let i = 0; i < 20 && !changes; i++) {
      const { data } = await db.from("audit_log").select("changes").eq("entity_id", customer).eq("action", "set_counter_customer_limit");
      changes = data?.[0]?.changes ?? null;
      if (!changes) await new Promise((r) => setTimeout(r, 100));
    }
    expect(changes).toMatchObject({ old: null, new: 50 });
  });

  it("the owner sets the courier cash debt limit (S7 #345); a save without it keeps it", async () => {
    await setRole("admin");
    const set = await call("PUT", "/admin/counter/settings", settingsBody({ courier_debt_limit: 150 }));
    expect((await set.json()).courier_debt_limit).toBe(150);
    const kept = await call("PUT", "/admin/counter/settings", settingsBody());
    expect((await kept.json()).courier_debt_limit).toBe(150);
    expect((await call("PUT", "/admin/counter/settings", settingsBody({ courier_debt_limit: -1 }))).status).toBe(400);
  });
});
