import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";
import { serviceClient } from "./helpers/store.js";
import { readJson, type JsonObject } from "./helpers/http.js";

/**
 * S11 returns through Express (docs/archive/tasks/s11-returns.md): the source lookup, the preview, a seller's return that waits
 * and the owner's approval or rejection, the Idempotency-Key, and a sale with a return that can no longer be voided.
 * Needs the API server (CI integration-e2e). Sales and returns stay in the test project; each run uses its own sale.
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api`;
const db = serviceClient();

let session: AuthSession;
let variantId: string;
let sale: { id: string; sale_number: number };

const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const setRole = (role: string) => db.from("users").update({ role }).eq("id", session.userId);
const back = (quantity: number, reason = "change_of_mind") => ({
  source: "counter_sale", sale_id: sale.id, lines: [{ line_no: 1, quantity, reason }],
});
const record = (body: unknown, key = randomUUID()) => call("POST", "/admin/returns", body, { "Idempotency-Key": key });

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
  variantId = await createStockedVariant(db, session.userId, 20, 10);
  await setRole("admin");
  const res = await call("POST", "/admin/counter/sales", {
    id: randomUUID(), sold_at: new Date().toISOString(), displayed_total: 40, payment_method: "cash",
    lines: [{ variant_id: variantId, quantity: 4, charged_unit_price: 10 }],
  });
  expect(res.status).toBe(201);
  sale = await readJson<typeof sale>(res);
});

afterAll(async () => {
  if (!session) return;
  await setRole("customer");
  await cleanupTestUser(session.userId);
});

describe("S11 returns", () => {
  it("finds the sale by its receipt number and refuses a bad lookup", async () => {
    await setRole("staff");
    const src = await call("GET", `/admin/returns/source?sale_number=${sale.sale_number}`);
    expect(src.status).toBe(200);
    expect((await readJson<{ lines: JsonObject[] }>(src)).lines[0]).toMatchObject({ line_no: 1, quantity: 4, returned: 0 });
    expect((await call("GET", "/admin/returns/source")).status).toBe(400);
    expect((await call("GET", `/admin/returns/source?sale_number=1&order_id=${randomUUID()}`)).status).toBe(400);
    expect((await call("GET", "/admin/returns/source?sale_number=999999999")).status).toBe(404);
  });

  it("previews the money and says a seller's return waits", async () => {
    await setRole("staff");
    const res = await call("POST", "/admin/returns/preview", back(1));
    expect(res.status).toBe(200);
    expect(await readJson(res)).toMatchObject({ refund_total: 10, waits_for_owner: true, refunds: [{ method: "cash", amount: 10 }] });
    expect((await call("POST", "/admin/returns/preview", back(9))).status).toBe(409);
  });

  it("needs a key, records once per key and refuses the key with other details", async () => {
    await setRole("staff");
    expect((await call("POST", "/admin/returns", back(1))).status).toBe(400);
    const key = randomUUID();
    const first = await record(back(1), key);
    expect(first.status).toBe(201);
    const made = await readJson(first);
    expect(made).toMatchObject({ status: "needs_owner", refund_total: 10 });
    const again = await readJson(await record(back(1), key));
    expect(again).toMatchObject({ id: made.id, replayed: true });
    expect((await record(back(2), key)).status).toBe(409);
    expect((await call("POST", `/admin/returns/${made.id}/approve`)).status).toBe(403);
    await setRole("admin");
    const approved = await call("POST", `/admin/returns/${made.id}/approve`);
    expect(approved.status).toBe(200);
    expect(await readJson(approved)).toMatchObject({ status: "posted" });
    const detail = await readJson(await call("GET", `/admin/returns/${made.id}`));
    expect(detail.refunds).toEqual([expect.objectContaining({ method: "cash", amount: 10 })]);
    expect((await call("POST", `/admin/returns/${made.id}/approve`)).status).toBe(409);
  });

  it("lets the owner reject with a reason and lists by status", async () => {
    await setRole("staff");
    const made = await readJson(await record(back(1)));
    await setRole("admin");
    expect((await call("POST", `/admin/returns/${made.id}/reject`, { reason: " " })).status).toBe(400);
    const rejected = await call("POST", `/admin/returns/${made.id}/reject`, { reason: "no receipt" });
    expect(await readJson(rejected)).toMatchObject({ status: "rejected", reject_reason: "no receipt" });
    const list = await readJson<{ items: Array<{ id: string; sale_number: number }>; total: number }>(await call("GET", "/admin/returns?status=rejected"));
    expect(list.items.some((r) => r.id === made.id && r.sale_number === sale.sale_number)).toBe(true);
    expect(list.total).toBeGreaterThanOrEqual(1);
    expect((await call("GET", "/admin/returns?status=nope")).status).toBe(400);
  });

  it("searches by receipt number, sale id and short code, as the owner and as a seller (#909)", async () => {
    type List = { items: Array<{ id: string; sale_id: string | null; created_by: string }>; total: number };
    const list = async (qs: string) => {
      const res = await call("GET", `/admin/returns?${qs}`);
      expect(res.status).toBe(200);
      return readJson<List>(res);
    };
    // The earlier cases recorded this sale's returns with this user, so both roles find them.
    for (const role of ["admin", "staff"]) {
      await setRole(role);
      for (const q of [String(sale.sale_number), `%23${sale.sale_number}`, sale.id]) {
        const found = await list(`q=${q}`);
        expect(found.items.length).toBeGreaterThanOrEqual(2);
        expect(found.items.every((r) => r.sale_id === sale.id)).toBe(true);
        // Without refunds.approve a seller sees only the returns they recorded.
        if (role === "staff") expect(found.items.every((r) => r.created_by === session.userId)).toBe(true);
      }
      // An 8-character code matches an order's short code only; this receipt has none, so the range filter runs and finds nothing.
      expect(await list(`q=${sale.id.slice(0, 8)}`)).toMatchObject({ items: [], total: 0 });
    }
  });

  it("answers an empty page with the total for an offset past the end, and refuses a repeated paging value (#909)", async () => {
    await setRole("admin");
    const res = await call("GET", `/admin/returns?q=${sale.sale_number}&offset=10000&limit=25`);
    expect(res.status).toBe(200);
    const page = await readJson<{ items: unknown[]; total: number }>(res);
    expect(page.items).toEqual([]);
    expect(page.total).toBeGreaterThanOrEqual(1);
    expect((await call("GET", "/admin/returns?limit=10&limit=20")).status).toBe(400);
  });

  it("posts the owner's own return at once, and the sale can no longer be voided", async () => {
    await setRole("admin");
    const res = await record(back(1, "faulty"));
    expect(await readJson(res)).toMatchObject({ status: "posted" });
    const voided = await call("POST", `/admin/counter/sales/${sale.id}/void`, { reason: "test" });
    expect(voided.status).toBe(409);
    expect(await readJson(voided)).toMatchObject({ code: "ST169" });
  });
});
