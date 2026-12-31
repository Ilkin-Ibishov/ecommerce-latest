import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

/** GET /admin/counter/debts (#891, #910): a store whose cap does not come back gets a 500, never a made-up cap. */
const h = vi.hoisted(() => ({ settings: null as unknown }));

const db = {
  storeId: "00000000-0000-4000-8000-000000000001",
  rpc: (fn: string) => Promise.resolve(
    fn === "counter_settings_effective"
      ? { data: h.settings, error: null }
      : { data: [{ customer_id: "c1", balance: 12.5, owed_since: "2026-12-01" }], error: null },
  ),
};

vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (req, _res, next) => {
    Object.assign(req, { store: { id: db.storeId }, user: { id: "user-1" }, admin: db, userRole: "admin" });
    next();
  }));

import counterCustomers from "../../src/routes/admin/counter-customers";
import { readJson } from "../helpers/http.js";

let server: Server;
let base: string;
const logError = vi.fn();

beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => {
    Object.assign(req, { log: { info: vi.fn(), warn: vi.fn(), error: logError } });
    next();
  });
  app.use(counterCustomers);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
beforeEach(() => { logError.mockClear(); });

describe("GET /admin/counter/debts: the store's debt cap", () => {
  it("answers the open debt with the store's own cap", async () => {
    h.settings = { debt_cap_enabled: true, debt_cap_amount: 300 };
    const res = await fetch(`${base}/admin/counter/debts`);
    expect(res.status).toBe(200);
    expect(await readJson(res)).toMatchObject({ open_debt: 12.5, cap_enabled: true, cap_amount: 300 });
  });

  it.each([
    ["no settings row", null],
    ["a cap with no amount", { debt_cap_enabled: true, debt_cap_amount: null }],
  ])("answers 500 and logs the missing cap by name (%s)", async (_name, settings) => {
    h.settings = settings;
    const res = await fetch(`${base}/admin/counter/debts`);
    expect(res.status).toBe(500);
    expect(await readJson(res)).toEqual({ error: "Internal server error" });
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.objectContaining({ code: "debt_cap_missing" }) }),
      "Failed to load the store's open debts and cap",
    );
  });
});
