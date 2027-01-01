import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Permission } from "@workspace/common";

/** GET /admin/today (docs/archive/design-notes/admin-today-one-request.md): who gets which section, failures and Baku dates. */
const h = vi.hoisted(() => ({
  role: "admin" as "admin" | "staff",
  keys: [] as Permission[],
  failing: new Set<string>(),
  answers: {} as Record<string, unknown>,
  calls: [] as { name: string; args?: Record<string, unknown>; ops: [string, unknown[]][] }[],
}));

/** Answers that are not a list: counter_settings_effective fills the store's debt cap (#891 reports it missing). */
const ANSWERS: Record<string, unknown> = { counter_settings_effective: { debt_cap_enabled: true, debt_cap_amount: 1000 } };

/** A query that records every step and answers by table or function name; a name in `failing` answers an error. */
function query(name: string, args?: Record<string, unknown>) {
  const entry = { name, args, ops: [] as [string, unknown[]][] };
  h.calls.push(entry);
  const chain: unknown = new Proxy({}, {
    get: (_t, prop: string) => {
      if (prop === "then") {
        const answer = h.failing.has(name)
          ? { data: null, count: null, error: { message: "boom", code: "XX000" } }
          : { data: (name in h.answers ? h.answers[name] : ANSWERS[name]) ?? [], count: 0, error: null };
        return (resolve: (v: unknown) => unknown) => Promise.resolve(answer).then(resolve);
      }
      return (...a: unknown[]) => { entry.ops.push([prop, a]); return chain; };
    },
  });
  return chain;
}
const db = {
  storeId: "store-1",
  from: (table: string) => query(table),
  rpc: (fn: string, args: Record<string, unknown>) => query(fn, args),
};

vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (req, _res, next) => {
    Object.assign(req, { store: { id: "store-1" }, user: { id: "user-1" }, admin: db, userRole: h.role, permissions: new Set(h.keys) });
    next();
  }));
vi.mock("../../src/lib/store-db", () => ({ storeDb: () => db }));
vi.mock("../../src/lib/onboarding-checklist", () => ({
  loadOnboarding: async () => ({ data: { steps: [], done: true } }),
}));

import today from "../../src/routes/admin/today";
import { readJson } from "../helpers/http.js";

interface Today {
  summary: unknown;
  signals: { reorder_suggestions_count: number | null } | null;
  agedHolds: unknown;
  sales: { today: unknown; yesterday: unknown } | null;
  moneyPlaces: { cashBox: unknown; bank: unknown; couriers: unknown; debts: unknown };
  onboarding: unknown;
  errors: string[];
}

let server: Server;
let base: string;
const logError = vi.fn();

beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => {
    Object.assign(req, { log: { info: vi.fn(), warn: vi.fn(), error: logError } });
    next();
  });
  app.use(today);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
beforeEach(() => {
  h.role = "admin";
  h.keys = [];
  h.failing = new Set();
  h.answers = {};
  h.calls = [];
  logError.mockClear();
});
afterEach(() => { vi.useRealTimers(); });

const get = () => fetch(`${base}/admin/today`);
const read = async () => readJson<Today>(await get());

/** The sections that carry data, money parts by their dotted name. */
function filled(body: Today): string[] {
  const { moneyPlaces, errors: _errors, ...sections } = body;
  const parts = Object.entries(moneyPlaces).map(([k, v]) => [`moneyPlaces.${k}`, v] as const);
  return [...Object.entries(sections), ...parts].filter(([, v]) => v !== null).map(([k]) => k).sort();
}

const MONEY = ["summary", "sales", "moneyPlaces.bank"];
const COUNTER = ["moneyPlaces.cashBox", "moneyPlaces.couriers", "moneyPlaces.debts"];

describe("GET /admin/today: sections by role", () => {
  const cases: Array<{ who: string; keys: Permission[]; sections: string[]; reorder?: number | null }> = [
    { who: "money.view only", keys: ["money.view"], sections: MONEY },
    { who: "+ counter.view", keys: ["money.view", "counter.view"], sections: [...MONEY, ...COUNTER] },
    { who: "+ stock.view and stock.adjust", keys: ["money.view", "stock.view", "stock.adjust"], sections: [...MONEY, "signals"], reorder: 0 },
    { who: "+ stock.view without stock.adjust", keys: ["money.view", "stock.view"], sections: [...MONEY, "signals"], reorder: null },
    { who: "+ orders.view", keys: ["money.view", "orders.view"], sections: [...MONEY, "agedHolds"] },
    { who: "Mühasib", keys: ["money.view", "counter.view", "orders.view"], sections: [...MONEY, ...COUNTER, "agedHolds"] },
  ];

  it("gives the owner every section", async () => {
    const body = await read();
    expect(filled(body)).toEqual([...MONEY, ...COUNTER, "signals", "agedHolds", "onboarding"].sort());
    expect(body.errors).toEqual([]);
  });

  it.each(cases)("$who: only the allowed sections, without errors", async ({ keys, sections, reorder }) => {
    h.role = "staff";
    h.keys = keys;
    const body = await read();
    expect(filled(body)).toEqual([...sections].sort());
    expect(body.errors).toEqual([]);
    if (reorder !== undefined) {
      expect(body.signals?.reorder_suggestions_count).toBe(reorder);
      expect(h.calls.some((c) => c.name === "get_reorder_suggestions")).toBe(reorder !== null);
    }
    expect(h.calls.some((c) => c.name === "cash_box_state")).toBe(keys.includes("counter.view"));
  });

  it("answers 403 without money.view and reads nothing", async () => {
    h.role = "staff";
    h.keys = ["counter.view", "stock.view", "orders.view"];
    const res = await get();
    expect(res.status).toBe(403);
    expect(h.calls).toEqual([]);
  });
});

describe("GET /admin/today: a section that fails", () => {
  it.each([
    { fails: "bank_state", section: "moneyPlaces.bank" },
    { fails: "orders", section: "summary" },
    { fails: "get_low_stock_signals", section: "signals" },
  ])("$section is null and named in errors; the others are filled", async ({ fails, section }) => {
    h.failing = new Set([fails]);
    const res = await get();
    expect(res.status).toBe(200);
    const body = await readJson<Today>(res);
    expect(body.errors).toEqual([section]);
    expect(filled(body)).toEqual(
      [...MONEY, ...COUNTER, "signals", "agedHolds", "onboarding"].filter((s) => s !== section).sort(),
    );
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ section }), expect.any(String));
  });

  it("names moneyPlaces.debts in errors when the store's debt cap does not come back (#891, #910)", async () => {
    h.answers = { counter_settings_effective: { debt_cap_enabled: true, debt_cap_amount: null } };
    const body = await read();
    expect(body.moneyPlaces.debts).toBeNull();
    expect(body.errors).toEqual(["moneyPlaces.debts"]);
  });
});

describe("GET /admin/today: dates are Asia/Baku", () => {
  it.each([
    { at: "2026-06-30T23:59:00+04:00", today: "2026-06-30", yesterday: "2026-06-29", month: "2026-06-01" },
    { at: "2026-07-01T00:01:00+04:00", today: "2026-07-01", yesterday: "2026-06-30", month: "2026-07-01" },
    { at: "2026-12-15T00:01:00+04:00", today: "2026-12-15", yesterday: "2026-12-14", month: "2026-12-01" },
  ])("at $at", async (c) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(c.at));
    await read();

    const days = h.calls.filter((call) => call.name === "money_summary").map((call) => [call.args?.p_from, call.args?.p_to]);
    expect(days).toEqual([[c.today, c.today], [c.yesterday, c.yesterday]]);

    const pending = h.calls.filter((call) => call.name === "orders").flatMap((call) => call.ops);
    expect(pending).toContainEqual(["gte", ["created_at", `${c.month}T00:00:00+04:00`]]);
    expect(pending).toContainEqual(["lte", ["created_at", `${c.today}T23:59:59.999999+04:00`]]);
  });
});
