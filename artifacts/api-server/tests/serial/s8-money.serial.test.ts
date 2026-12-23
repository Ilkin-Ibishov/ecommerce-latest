import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "../helpers/auth.js";
import { cleanupTestUser } from "../helpers/cleanup.js";
import { generatePhone } from "../helpers/isolation.js";
import { serviceClient } from "../helpers/store.js";
import { readJson } from "../helpers/http.js";

/**
 * S8 money page through Express (docs/archive/tasks/s8-money-page.md): who may see it, expenses with a client key, the bank
 * start, commission, transfers and checks, and the period summary. Serial: it starts the store's cash box and bank,
 * and parallel files would move expected cash and bank between a read and a check.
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
const bakuToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Baku" }).format(new Date());
const bank = async () => readJson(await call("GET", "/admin/bank"));

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
  await setRole("admin");
  const cash = await readJson(await call("GET", "/admin/cash/box"));
  if (!cash.started) expect((await call("POST", "/admin/cash/start", { counts: { "10": 5 } })).status).toBe(201);
  if (!(await bank()).started) expect((await call("POST", "/admin/bank/start", { balance: 500 })).status).toBe(201);
});

afterAll(async () => {
  if (!session) return;
  await setRole("customer");
  await cleanupTestUser(session.userId);
});

describe("S8 money page", () => {
  it("is the owner's: a seller records only a cash expense, a courier nothing", async () => {
    const today = bakuToday();
    await setRole("staff");
    for (const path of [`/admin/money/summary?from=${today}&to=${today}`, "/admin/bank"]) {
      expect((await call("GET", path)).status).toBe(403);
    }
    const bankExpense = await call("POST", "/admin/expenses",
      { category: "rent", amount: 5, paid_from: "bank", spent_on: today, note: "Kirayə" });
    expect(bankExpense.status).toBe(403);
    expect((await readJson(bankExpense)).error).toBe("money_role_not_allowed");
    await setRole("courier");
    expect((await call("POST", "/admin/expenses",
      { category: "transport", amount: 5, paid_from: "cash", spent_on: today, note: "Taksi", person_id: session.userId })).status).toBe(403);
  });

  it("records a seller's cash expense once per key, lowers expected cash and lets the owner reverse it once", async () => {
    await setRole("admin");
    const before = await readJson(await call("GET", "/admin/cash/box"));
    await setRole("staff");
    const body = { category: "transport", amount: 7.5, paid_from: "cash", spent_on: bakuToday(), note: "Taksi",
      person_id: session.userId, client_key: randomUUID() };
    const first = await call("POST", "/admin/expenses", body);
    expect(first.status).toBe(201);
    const row = await readJson(first);
    expect(await readJson(await call("POST", "/admin/expenses", body))).toMatchObject({ id: row.id, replayed: true });
    expect((await readJson(await call("POST", "/admin/expenses", { ...body, amount: 8 }))).error).toBe("invalid_expense");
    expect((await call("POST", `/admin/expenses/${row.id}/reverse`, { reason: "Səhv" })).status).toBe(403);
    await setRole("admin");
    const after = await readJson(await call("GET", "/admin/cash/box"));
    expect(Number(after.expected)).toBeCloseTo(Number(before.expected) - 7.5, 2);
    expect((await call("POST", `/admin/expenses/${row.id}/reverse`, { reason: "Səhv" })).status).toBe(201);
    const again = await call("POST", `/admin/expenses/${row.id}/reverse`, { reason: "Səhv" });
    expect((await readJson(again)).error).toBe("money_record_not_reversible");
  });

  it("#613: takes the owner's new reasons and refuses the retired packaging and unknown keys", async () => {
    await setRole("staff");
    const body = { amount: 2, paid_from: "cash", spent_on: bakuToday(), note: "Avans", person_id: session.userId };
    for (const category of ["packaging", "fuel"]) {
      const refused = await call("POST", "/admin/expenses", { ...body, category });
      expect(refused.status).toBe(400);
      expect((await readJson(refused)).error).toBe("invalid_expense");
    }
    const saved = await call("POST", "/admin/expenses", { ...body, category: "salary_advance", client_key: randomUUID() });
    expect(saved.status).toBe(201);
    const row = await readJson(saved);
    expect(row.category).toBe("salary_advance");
    await setRole("admin"); // put the till back as it was for the tests below
    expect((await call("POST", `/admin/expenses/${row.id}/reverse`, { reason: "Test" })).status).toBe(201);
  });

  it("moves the expected bank balance with transfers and takes a check as the new base", async () => {
    await setRole("admin");
    expect((await call("PUT", "/admin/bank/settings", { commission_pct: 11 })).status).toBe(400);
    expect((await call("PUT", "/admin/bank/settings", { commission_pct: 1.5 })).status).toBe(200);
    expect((await call("POST", "/admin/bank/start", { balance: 1 })).status).toBe(409);
    const start = Number((await bank()).expected_in_bank);
    const key = randomUUID();
    const move = { kind: "transfer_in", amount: 40, reason: "Öz kartımdan", client_key: key };
    const first = await readJson(await call("POST", "/admin/bank/movements", move));
    expect(await readJson(await call("POST", "/admin/bank/movements", move))).toMatchObject({ id: first.id, replayed: true });
    expect(Number((await bank()).expected_in_bank)).toBeCloseTo(start + 40, 2);
    const noReason = await call("POST", "/admin/bank/checks", { actual_balance: start + 41 });
    expect((await readJson(noReason)).error).toBe("invalid_bank_check");
    const check = await call("POST", "/admin/bank/checks", { actual_balance: start + 41, reason: "unknown" });
    expect(check.status).toBe(201);
    expect(Number((await readJson(check)).difference)).toBeCloseTo(1, 2);
    expect(Number((await bank()).expected_in_bank)).toBeCloseTo(start + 41, 2);
    expect((await call("POST", `/admin/bank/movements/${first.id}/reverse`, { reason: "Səhv" })).status).toBe(201);
    expect(Number((await bank()).expected_in_bank)).toBeCloseTo(start + 1, 2);
  });

  it("does not take a bank expense dated before today's check off the bank again; one dated today it does", async () => {
    await setRole("admin");
    const yesterday = new Date(Date.parse(`${bakuToday()}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const base = Number((await bank()).expected_in_bank);
    const check = await call("POST", "/admin/bank/checks", { actual_balance: base });
    expect(check.status).toBe(201);
    const expense = (spent_on: string, amount: number) => call("POST", "/admin/expenses",
      { category: "rent", amount, paid_from: "bank", spent_on, note: "Kirayə", client_key: randomUUID() });
    expect((await expense(yesterday, 30)).status).toBe(201);
    const after = await bank();
    expect(Number(after.expected_in_bank)).toBeCloseTo(base, 2);
    expect(Number(after.backdated_expenses)).toBeCloseTo(30, 2);
    expect((await expense(bakuToday(), 4)).status).toBe(201);
    expect(Number((await bank()).expected_in_bank)).toBeCloseTo(base - 4, 2);
  });

  it("gives the owner a period summary and refuses a bad period", async () => {
    await setRole("admin");
    const today = bakuToday();
    const res = await call("GET", `/admin/money/summary?from=${today}&to=${today}`);
    expect(res.status).toBe(200);
    const sum = await readJson(res);
    for (const key of ["revenue", "cogs", "gross_profit", "expenses_total", "commission_actual", "commission_estimated", "net_profit", "money_in"]) {
      expect(sum).toHaveProperty(key);
    }
    expect((await call("GET", "/admin/money/summary?from=2026-02-30&to=2026-03-01")).status).toBe(400);
    const backwards = await call("GET", "/admin/money/summary?from=2026-03-02&to=2026-03-01");
    expect((await readJson(backwards)).error).toBe("invalid_period");
    const activity = await readJson(await call("GET", `/admin/money/activity?from=${today}&to=${today}`));
    expect(Array.isArray(activity.expenses)).toBe(true);
  });
});
