import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// S9: the manual order, order edit, call and transfer routers. The database checks statuses, totals, holds and
// stores (supabase/tests/s9_*.test.sql); this checks what the routers send it and how they answer.
const h = vi.hoisted(() => {
  const init = () => ({
    role: "staff" as "admin" | "staff",
    order: { id: "o1", status: "phone_verified", total_azn: 23, discount_azn: 0, delivery_fee_azn: 3, coupon_id: null,
      entered_by: "actor-1", user_id: null, customer_phone: "+994501112233" } as Record<string, unknown> | null,
    lines: [{ id: "00000000-0000-4000-8000-0000000000b1", variant_id: "v1", product_price_snapshot: 8, line_total: 16 }] as Array<Record<string, unknown>>,
    customers: [{ id: "c1" }] as Array<{ id: string }>,
    rpcError: null as { code?: string; message: string } | null,
    rpcData: null as unknown,
    rpcCalls: [] as Array<{ fn: string; params: Record<string, unknown> }>,
    quote: { ok: true, quote: { subtotal: 20, discount: 0, deliveryFee: 3, netGoods: 20, total: 23, couponId: null,
      items: [{ product_id: "p1", variant_id: "v1", quantity: 2, line_total: 20 }] } } as Record<string, unknown>,
    priced: { ok: true, items: [] } as Record<string, unknown>,
    fee: 3 as number | null,
    short: [{ variant_id: "v1", title: "Cup (C-1)", needed: 3, available: 1 }] as Array<Record<string, unknown>>,
    shortArgs: [] as unknown[][],
  });
  const state = init();
  const writeAudit = vi.fn();
  const queueNotification = vi.fn(async () => {});
  return { state, writeAudit, queueNotification, reset: () => { Object.assign(state, init()); writeAudit.mockReset(); queueNotification.mockClear(); } };
});

function chain(result: () => { data: unknown; error: unknown }) {
  const c: Record<string, unknown> = {
    select: () => c, eq: () => c, in: () => c,
    limit: async () => result(),
    maybeSingle: async () => result(),
    then: (res: (v: unknown) => void) => res(result()),
  };
  return c;
}

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's session mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("./helpers/session-stub")).session));
vi.mock("./helpers/session-stub", () => ({
  session: (req: Record<string, unknown>, _res: unknown, next: () => void): void => {
    req.user = { id: "actor-1" };
    req.userRole = h.state.role;
    req.admin = {
      from(table: string) {
        if (table === "orders") return chain(() => ({ data: h.state.order, error: null }));
        if (table === "order_items") return chain(() => ({ data: h.state.lines, error: null }));
        if (table === "users") return chain(() => ({ data: h.state.customers, error: null }));
        throw new Error(`Unexpected table: ${table}`);
      },
      async rpc(fn: string, params: Record<string, unknown>) {
        h.state.rpcCalls.push({ fn, params });
        if (h.state.rpcError) return { data: null, error: h.state.rpcError };
        return { data: h.state.rpcData, error: null };
      },
    };
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: h.writeAudit }));
vi.mock("../../src/lib/notifications", () => ({ queueNotification: h.queueNotification }));
vi.mock("../../src/services/order-quote", () => ({ quoteOrder: async () => h.state.quote }));
vi.mock("../../src/services/order-short-lines", () => ({
  shortLines: async (...args: unknown[]) => { h.state.shortArgs.push(args.slice(1)); return h.state.short; },
}));
vi.mock("../../src/services/order-lines-price", () => ({
  priceLines: async () => h.state.priced,
  storeFee: async () => h.state.fee,
  couponDiscount: async () => 0,
  boxLinesTotal: async () => 0,
}));

let server: Server;
let base: string;
beforeAll(async () => {
  const express = (await import("express")).default;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.store = { id: "00000000-0000-4000-8000-000000000001", slug: "", status: "active" };
    next();
  });
  for (const m of ["manual-orders", "order-edit", "order-calls-transfers"]) {
    app.use((await import(`../../src/routes/admin/${m}.ts`)).default);
  }
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => h.reset());

const send = (method: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const P = "00000000-0000-4000-8000-0000000000a1";
const M = "00000000-0000-4000-8000-0000000000c1";
const manual = { source: "phone", customer_name: "Aysel", customer_phone: "050 111 22 33", delivery_address: "Baku",
  items: [{ product_id: P, quantity: 2 }], displayed_total: 20, displayed_delivery_fee: 3 };

describe("POST /admin/orders/manual", () => {
  it("places the order, links the one customer with the phone, audits and sends no WhatsApp message (#615)", async () => {
    const res = await send("POST", "/admin/orders/manual", manual);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ total: 23, delivery_fee: 3, customer_linked: true });
    const call = h.state.rpcCalls[0]!;
    expect(call.fn).toBe("place_manual_order");
    expect(call.params).toMatchObject({ p_actor: "actor-1", p_source: "phone", p_user_id: "c1", p_subtotal: 20, p_delivery_fee: 3 });
    expect(h.writeAudit).toHaveBeenCalledOnce();
    expect(h.queueNotification).not.toHaveBeenCalled();
  });

  it("passes the address details to the database as one trimmed object (#500)", async () => {
    const res = await send("POST", "/admin/orders/manual",
      { ...manual, address_details: { building: " 12A ", entrance: "", floor: "5/9", apartment: null } });
    expect(res.status).toBe(201);
    expect(h.state.rpcCalls[0]!.params.p_address).toEqual({ building: "12A", floor: "5/9" });
  });

  it("sends no address object when no detail is given (#500)", async () => {
    await send("POST", "/admin/orders/manual", manual);
    expect(h.state.rpcCalls[0]!.params.p_address).toBeUndefined();
  });

  it("passes the time answer, and takes a pickup without a city or address (#508)", async () => {
    const delivery = { city: null, methodId: "m1", methodName: "Mağazadan götürmə", isPickup: true };
    h.state.quote = { ok: true, quote: { ...(h.state.quote.quote as object), delivery } };
    const { delivery_address: _none, ...noAddress } = manual;
    const res = await send("POST", "/admin/orders/manual", { ...noAddress, delivery_time: { choice: "date", date: "2026-12-31" } });
    expect(res.status).toBe(201);
    expect(h.state.rpcCalls[0]).toMatchObject({ fn: "place_manual_order_with_delivery", params: {
      p_city: null, p_method: "m1", p_delivery_address: "Mağazadan götürmə", p_schedule: { choice: "date", date: "2026-12-31" } } });
  });

  it("refuses a phone order without a time answer on a store with methods (#508)", async () => {
    const delivery = { city: "Bakı", methodId: "m1", methodName: "Kuryer", isPickup: false };
    h.state.quote = { ok: true, quote: { ...(h.state.quote.quote as object), delivery } };
    const refused = await send("POST", "/admin/orders/manual", { ...manual, city: "Bakı", delivery_method_id: M });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: "delivery_time_required" });
    // An agreed window alone does not answer "when": it only adds hours to a chosen day.
    const windowOnly = await send("POST", "/admin/orders/manual", { ...manual, city: "Bakı", delivery_method_id: M,
      delivery_window: { date: "2099-01-05", start: "10:00", end: "12:00" } });
    expect(windowOnly.status).toBe(400);
    expect(h.state.rpcCalls).toHaveLength(0);
  });

  it("passes an agreed window with the time answer in the same placement (#508, #614)", async () => {
    const delivery = { city: "Bakı", methodId: "m1", methodName: "Kuryer", isPickup: false };
    h.state.quote = { ok: true, quote: { ...(h.state.quote.quote as object), delivery } };
    const time = { choice: "date", date: "2099-01-05" };
    const win = { date: "2099-01-05", start: "10:00", end: "12:00" };
    const res = await send("POST", "/admin/orders/manual", { ...manual, city: "Bakı", delivery_method_id: M, delivery_time: time, delivery_window: win });
    expect(res.status).toBe(201);
    expect(h.state.rpcCalls[0]).toMatchObject({ fn: "place_manual_order_with_delivery", params: { p_schedule: time, p_window: win } });
  });

  it("asks a delivery for an address, and refuses an impossible day (#508)", async () => {
    const noAddress = await send("POST", "/admin/orders/manual", { ...manual, delivery_address: " " });
    expect(noAddress.status).toBe(400);
    const badDay = await send("POST", "/admin/orders/manual", { ...manual, delivery_time: { choice: "date", date: "2026-02-31" } });
    expect(badDay.status).toBe(400);
    expect(h.state.rpcCalls).toHaveLength(0);
  });

  it("passes a pin read from the customer's location link, and refuses one abroad (#505)", async () => {
    const res = await send("POST", "/admin/orders/manual", { ...manual, delivery_location: { lat: 40.4093, lng: 49.8671 } });
    expect(res.status).toBe(201);
    expect(h.state.rpcCalls[0]!.params.p_address).toEqual({ lat: 40.4093, lng: 49.8671, address_source: "pin" });
    h.reset();
    const abroad = await send("POST", "/admin/orders/manual", { ...manual, delivery_location: { lat: 48.85, lng: 2.35 } });
    expect(abroad.status).toBe(400);
    expect(h.state.rpcCalls).toHaveLength(0);
  });

  it("refuses a detail over 100 characters before pricing or saving (#500)", async () => {
    const res = await send("POST", "/admin/orders/manual", { ...manual, address_details: { landmark: "a".repeat(101) } });
    expect(res.status).toBe(400);
    expect(h.state.rpcCalls).toHaveLength(0);
  });

  it("refuses a phone that is not a whole number before pricing or saving", async () => {
    for (const customer_phone of ["12", "+99450123", "abc", "+9053"]) {
      const res = await send("POST", "/admin/orders/manual", { ...manual, customer_phone });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_phone" });
    }
    expect(h.state.rpcCalls).toHaveLength(0);
  });

  it("takes an international number typed with a +", async () => {
    const res = await send("POST", "/admin/orders/manual", { ...manual, customer_phone: "+90 532 123 45 67" });
    expect(res.status).toBe(201);
    expect(h.state.rpcCalls[0]!.params.p_customer_phone).toBe("+90 532 123 45 67");
  });

  it("links no account when two customers share the phone", async () => {
    h.state.customers = [{ id: "c1" }, { id: "c2" }];
    await send("POST", "/admin/orders/manual", manual);
    expect(h.state.rpcCalls[0]!.params.p_user_id).toBeUndefined();
  });

  it("refuses bad input, maps short stock to 409 and passes total_changed", async () => {
    expect((await send("POST", "/admin/orders/manual", { ...manual, source: "online" })).status).toBe(400);
    h.state.quote = { ok: false, status: 400, body: { error: "Insufficient stock", product_id: P } };
    h.state.priced = { ok: true, items: [{ product_id: P, variant_id: "v1", quantity: 3, product_title_snapshot: "Cup", sku_snapshot: "C-1" }] };
    const short = await send("POST", "/admin/orders/manual", manual);
    expect(short.status).toBe(409);
    expect(await short.json()).toEqual({ error: "insufficient_available_stock", code: "ST014", items: h.state.short });
    expect(h.state.shortArgs[0]).toEqual([[{ variant_id: "v1", quantity: 3, title: "Cup (C-1)" }]]);
    h.state.quote = { ok: false, status: 409, body: { error: "total_changed", total: 30 } };
    expect((await send("POST", "/admin/orders/manual", manual)).status).toBe(409);
    expect(h.state.rpcCalls).toEqual([]);
  });

  it("answers the database's stock refusal as 409", async () => {
    h.state.rpcError = { code: "ST014", message: "Insufficient available stock" };
    const res = await send("POST", "/admin/orders/manual", manual);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "insufficient_available_stock", items: h.state.short });
  });

  it("rounds lines and subtotal to the qəpik the database checks (3 x 1.10)", async () => {
    h.state.quote = { ok: true, quote: { subtotal: 1.1 * 3, discount: 0, deliveryFee: 3, netGoods: 1.1 * 3, total: 1.1 * 3 + 3,
      couponId: null, items: [{ product_id: P, variant_id: "v1", quantity: 3, product_price_snapshot: 1.1, line_total: 1.1 * 3 }] } };
    const res = await send("POST", "/admin/orders/manual", { ...manual, displayed_total: 3.3 });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ total: 6.3 });
    const params = h.state.rpcCalls[0]!.params;
    expect(params.p_subtotal).toBe(3.3);
    expect((params.p_items as Array<{ line_total: number }>)[0]!.line_total).toBe(3.3);
  });

  it("replays a retry before pricing it again, even when stock or prices moved since", async () => {
    h.state.quote = { ok: false, status: 400, body: { error: "Insufficient stock", product_id: P } };
    h.state.order = { ...h.state.order, total_azn: 99 };
    const res = await send("POST", "/admin/orders/manual", manual, { "Idempotency-Key": "6f1c2a9e-3b7d-4c5e-9a41-2d8e7f60b913" });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ total: 99, replayed: true });
  });

  it("treats another staff member's order under the same key as a conflict", async () => {
    h.state.order = { ...h.state.order, entered_by: "actor-2" };
    const res = await send("POST", "/admin/orders/manual", manual, { "Idempotency-Key": "6f1c2a9e-3b7d-4c5e-9a41-2d8e7f60b913" });
    expect(res.status).toBe(409);
    expect(h.state.rpcCalls).toEqual([]);
  });

  it("replays the first order on a retry with the same key", async () => {
    const res = await send("POST", "/admin/orders/manual", manual, { "Idempotency-Key": "6f1c2a9e-3b7d-4c5e-9a41-2d8e7f60b913" });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ order_id: "o1", total: 23, replayed: true });
    expect(h.state.rpcCalls).toEqual([]);
  });
});

describe("PATCH /admin/orders/:id", () => {
  const keep3 = { items: [{ item_id: "00000000-0000-4000-8000-0000000000b1", quantity: 3 }] };
  it("previews the new totals without saving", async () => {
    const res = await send("PATCH", "/admin/orders/o1", { ...keep3, preview: true });
    expect(await res.json()).toMatchObject({ subtotal: 24, new_total: 27, reconfirm: true, preview: true });
    expect(h.state.rpcCalls).toEqual([]);
  });

  it("needs the total staff saw before saving lines, then saves them at the kept price", async () => {
    expect((await send("PATCH", "/admin/orders/o1", keep3)).status).toBe(409);
    h.state.rpcData = { new_total: 27, reconfirm: true };
    const res = await send("PATCH", "/admin/orders/o1", { ...keep3, displayed_total: 27 });
    expect(res.status).toBe(200);
    expect(h.state.rpcCalls[0]!.params).toMatchObject({ p_items: [{ item_id: "00000000-0000-4000-8000-0000000000b1", quantity: 3, line_total: 24 }],
      p_subtotal: 24, p_set_fee: true, p_fee: 3 });
  });

  it("adds a new line for a kept variant to that line", async () => {
    h.state.priced = { ok: true, items: [{ product_id: "p1", variant_id: "v1", quantity: 1, line_total: 10 }] };
    await send("PATCH", "/admin/orders/o1", { items: [{ item_id: "00000000-0000-4000-8000-0000000000b1", quantity: 2 }, { product_id: P, quantity: 1 }], preview: true });
    const res = await send("PATCH", "/admin/orders/o1", { items: [{ item_id: "00000000-0000-4000-8000-0000000000b1", quantity: 2 }, { product_id: P, quantity: 1 }], displayed_total: 27 });
    expect(res.status).toBe(200);
    expect(h.state.rpcCalls[0]!.params.p_items).toEqual([{ item_id: "00000000-0000-4000-8000-0000000000b1", quantity: 3, line_total: 24 }]);
  });

  it("asks again only above the total the customer agreed to", async () => {
    h.state.order = { ...h.state.order, total_azn: 27, confirmed_total: 19 };
    const back = await send("PATCH", "/admin/orders/o1", { items: [{ item_id: "00000000-0000-4000-8000-0000000000b1", quantity: 2 }], preview: true });
    expect(await back.json()).toMatchObject({ new_total: 19, reconfirm: false });
    const up = await send("PATCH", "/admin/orders/o1", { items: [{ item_id: "00000000-0000-4000-8000-0000000000b1", quantity: 3 }], preview: true });
    expect(await up.json()).toMatchObject({ new_total: 27, reconfirm: true });
  });

  it("names the short lines when the database refuses the holds, counting the order's own holds", async () => {
    h.state.lines = [{ ...h.state.lines[0]!, product_title_snapshot: "Cup", sku_snapshot: "C-1" }];
    h.state.rpcError = { code: "ST014", message: "Insufficient available stock" };
    const res = await send("PATCH", "/admin/orders/o1", { ...keep3, displayed_total: 27 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "insufficient_available_stock", code: "ST014", items: h.state.short });
    expect(h.state.shortArgs[0]).toEqual([[{ variant_id: "v1", quantity: 3, title: "Cup (C-1)" }], ["00000000-0000-4000-8000-0000000000b1"]]);
  });

  it("changes only the contact without touching money", async () => {
    h.state.rpcData = { new_total: 23, reconfirm: false };
    const res = await send("PATCH", "/admin/orders/o1", { contact: { delivery_address: "Sumqayit" } });
    expect(res.status).toBe(200);
    // #504: the new address goes through change_order_address, so it lands in the order's address history.
    expect(h.state.rpcCalls[0]).toMatchObject({ fn: "change_order_address", params: { p_order: "o1", p_address: { delivery_address: "Sumqayit" } } });
    expect(h.state.rpcCalls[1]!.params).toMatchObject({ p_items: null, p_subtotal: 16, p_set_fee: false, p_contact: null });
  });

  it("checks a changed phone, and lets an unchanged bad one save", async () => {
    h.state.rpcData = { new_total: 23, reconfirm: false };
    const bad = await send("PATCH", "/admin/orders/o1", { contact: { customer_phone: "12" } });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "invalid_phone" });
    expect(h.state.rpcCalls).toHaveLength(0);
    h.state.order = { ...h.state.order, customer_phone: "12" };
    expect((await send("PATCH", "/admin/orders/o1", { contact: { customer_phone: "12", delivery_address: "Sumqayit" } })).status).toBe(200);
    expect((await send("PATCH", "/admin/orders/o1", { contact: { customer_phone: "050 111 22 33" } })).status).toBe(200);
    expect((await send("PATCH", "/admin/orders/o1", { contact: { customer_phone: "+905321234567" } })).status).toBe(200);
  });

  it("refuses an order past the courier, a line of another order and an empty body", async () => {
    expect((await send("PATCH", "/admin/orders/o1", {})).status).toBe(400);
    expect((await send("PATCH", "/admin/orders/o1", { items: [{ item_id: "00000000-0000-4000-8000-0000000000b9", quantity: 1 }], preview: true })).status).toBe(404);
    // #499: preparing and ready_for_dispatch take a change at packing (s499 test); shipped is past it.
    h.state.order = { ...h.state.order, status: "shipped" };
    expect((await send("PATCH", "/admin/orders/o1", keep3)).status).toBe(409);
    h.state.order = null;
    expect((await send("PATCH", "/admin/orders/o1", keep3)).status).toBe(404);
  });
});

describe("calls and transfers", () => {
  it("logs a confirming call without sending a customer WhatsApp message (#615)", async () => {
    h.state.rpcData = { id: "call1", confirmed: true };
    const res = await send("POST", "/admin/orders/o1/calls", { outcome: "answered", confirm: true });
    expect(res.status).toBe(201);
    expect(h.state.rpcCalls[0]).toEqual({ fn: "log_order_call", params: { p_order: "o1", p_actor: "actor-1",
      p_outcome: "answered", p_note: undefined, p_confirm: true } });
    expect(h.queueNotification).not.toHaveBeenCalled();
  });

  it("answers a finished order's call refusal as 409", async () => {
    h.state.rpcError = { code: "OR003", message: "finished" };
    const res = await send("POST", "/admin/orders/o1/calls", { outcome: "no_answer" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "order_finished", code: "OR003" });
  });

  it("records a transfer in qəpik and refuses a fraction of a qəpik", async () => {
    expect((await send("POST", "/admin/orders/o1/transfers", { amount: 1.005 })).status).toBe(400);
    expect((await send("POST", "/admin/orders/o1/transfers", { amount: 12.5 })).status).toBe(201);
    h.state.rpcError = { code: "OR006", message: "above" };
    expect((await send("POST", "/admin/orders/o1/transfers", { amount: 50 })).status).toBe(409);
  });

  it("lets only the owner void a transfer, with a reason", async () => {
    expect((await send("POST", "/admin/orders/o1/transfers/t1/void", { reason: "typo" })).status).toBe(403);
    h.state.role = "admin";
    expect((await send("POST", "/admin/orders/o1/transfers/t1/void", { reason: "  " })).status).toBe(400);
    expect((await send("POST", "/admin/orders/o1/transfers/t1/void", { reason: "typo" })).status).toBe(200);
    expect(h.state.rpcCalls[0]!.params).toEqual({ p_order: "o1", p_transfer: "t1", p_actor: "actor-1", p_reason: "typo" });
  });
});
