import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// #499 (BR-20): a change of lines while the order is preparing or ready_for_dispatch. The database corrects the stock
// and checks the reason (supabase/tests/packing_edit.test.sql); this checks what the router asks for and sends.
const ITEM = "00000000-0000-4000-8000-0000000000b1";
const h = vi.hoisted(() => {
  const init = () => ({
    role: "admin" as "admin" | "staff",
    order: { id: "o1", status: "preparing", total_azn: 19, discount_azn: 0, delivery_fee_azn: 3, coupon_id: null,
      customer_phone: "+994501112233", delivery_method_id: null, delivery_method_name: null } as Record<string, unknown>,
    lines: [{ id: "00000000-0000-4000-8000-0000000000b1", variant_id: "v1", product_price_snapshot: 8, line_total: 16 }],
    rpcError: null as { code?: string; message: string } | null,
    rpcCalls: [] as Array<{ fn: string; params: Record<string, unknown> }>,
    method: { id: "m1", price: 5, free_over: 30 } as Record<string, unknown> | null,
  });
  const state = init();
  const writeAudit = vi.fn();
  return { state, writeAudit, reset: () => { Object.assign(state, init()); writeAudit.mockReset(); } };
});

function chain(result: () => { data: unknown; error: unknown }) {
  const c: Record<string, unknown> = {
    select: () => c, eq: () => c, in: () => c,
    maybeSingle: async () => result(),
    then: (res: (v: unknown) => void) => res(result()),
  };
  return c;
}

// #543: the route runs requireTeam + guard(); requireTeam runs this session stub (helpers/team-mock).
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
        throw new Error(`Unexpected table: ${table}`);
      },
      async rpc(fn: string, params: Record<string, unknown>) {
        h.state.rpcCalls.push({ fn, params });
        if (h.state.rpcError) return { data: null, error: h.state.rpcError };
        return { data: { new_total: params.p_subtotal, reconfirm: false }, error: null };
      },
    };
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: h.writeAudit }));
vi.mock("../../src/services/order-lines-price", () => ({
  priceLines: async () => ({ ok: true, items: [] }),
  storeFee: async () => 3,
  couponDiscount: async () => 0,
  boxLinesTotal: async () => 0,
}));
vi.mock("../../src/services/delivery-methods", async (actual) => ({
  ...(await actual<typeof import("../../src/services/delivery-methods")>()),
  loadDeliveryMethod: async () => h.state.method,
  loadDeliveryMethods: async () => { throw new Error("a packed order keeps its own method"); },
}));

let server: Server;
let base: string;
beforeAll(async () => {
  const express = (await import("express")).default;
  const app = express();
  app.use(express.json());
  app.use((await import("../../src/routes/admin/order-edit.ts")).default);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => h.reset());

const patch = (body: unknown) =>
  fetch(`${base}/admin/orders/o1`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const one = { items: [{ item_id: ITEM, quantity: 1 }] };
const packing = { reason: " One cup broken ", stock_reason: "damaged", customer_agreed: true };

describe("PATCH /admin/orders/:id at packing", () => {
  it("is the owner's: a seller does not write stock off", async () => {
    h.state.role = "staff";
    const res = await patch({ ...one, preview: true });
    expect([res.status, await res.json()]).toEqual([403, { error: "packing_edit_owner_only", code: "OR019" }]);
  });

  it("previews a change of lines with no packing fields", async () => {
    const res = await patch({ ...one, preview: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ subtotal: 8, delivery_fee: 3, new_total: 11, reconfirm: false, preview: true });
    expect(h.state.rpcCalls).toEqual([]);
  });

  it("saves only with a reason and the customer's yes", async () => {
    const r1 = await patch({ ...one, displayed_total: 11 });
    expect([r1.status, await r1.json()]).toEqual([400, { error: "packing_reason_required", code: "OR017" }]);
    const r2 = await patch({ ...one, displayed_total: 11, packing: { ...packing, reason: "   " } });
    expect(r2.status).toBe(400);
    const r3 = await patch({ ...one, displayed_total: 11, packing: { ...packing, customer_agreed: false } });
    expect(await r3.json()).toEqual({ error: "customer_agreed_required" });
    expect((await patch({ ...one, displayed_total: 11, packing: { ...packing, stock_reason: "customer_change" } })).status).toBe(400);
    expect(h.state.rpcCalls).toEqual([]);
  });

  it("changes lines only: no contact, no delivery, not without lines", async () => {
    for (const body of [{ ...one, contact: { notes: "x" } }, { ...one, city: "Bakı" }, { contact: { notes: "x" } }]) {
      const res = await patch({ ...body, packing });
      expect([res.status, await res.json()]).toEqual([409, { error: "packing_edit_lines_only" }]);
    }
  });

  it("saves through edit_packed_order with the trimmed reason, and leaves the audit to it", async () => {
    const res = await patch({ ...one, displayed_total: 11, packing });
    expect(res.status).toBe(200);
    expect(h.state.rpcCalls).toEqual([{ fn: "edit_packed_order", params: {
      p_order: "o1", p_actor: "actor-1", p_items: [{ item_id: ITEM, quantity: 1, line_total: 8 }], p_subtotal: 8, p_discount: 0,
      p_set_fee: true, p_fee: 3, p_reason: "One cup broken", p_stock_reason: "damaged" } }]);
    expect(h.writeAudit).not.toHaveBeenCalled();
  });

  it("prices a ready order's fee from its own method and asks again above the agreed total", async () => {
    h.state.order = { ...h.state.order, status: "ready_for_dispatch", delivery_method_id: "m1", delivery_method_name: "Courier",
      total_azn: 21, delivery_fee_azn: 5 };
    const down = await patch({ ...one, preview: true });
    expect(await down.json()).toMatchObject({ delivery_fee: 5, new_total: 13, reconfirm: false });
    const up = await patch({ items: [{ item_id: ITEM, quantity: 4 }], preview: true });
    expect(await up.json()).toMatchObject({ subtotal: 32, delivery_fee: 0, new_total: 32, reconfirm: true });
    h.state.method = null;
    const kept = await patch({ ...one, preview: true });
    expect(await kept.json()).toMatchObject({ delivery_fee: 5, new_total: 13 });
    // A method deleted since (name kept, id gone) keeps the order's fee, not the store's old rule.
    h.state.order = { ...h.state.order, delivery_method_id: null };
    const deleted = await patch({ ...one, displayed_total: 13, packing });
    expect(deleted.status).toBe(200);
    expect(h.state.rpcCalls.at(-1)!.params).toMatchObject({ p_set_fee: false });
  });

  it("answers the database's refusals", async () => {
    h.state.rpcError = { code: "ST014", message: "Insufficient available stock" };
    const short = await patch({ ...one, displayed_total: 11, packing });
    expect([short.status, await short.json()]).toEqual([409, { error: "insufficient_available_stock", code: "ST014" }]);
    h.state.rpcError = { code: "OR018", message: "went out with a courier" };
    const res = await patch({ ...one, displayed_total: 11, packing });
    expect([res.status, await res.json()]).toMatchObject([409, { error: "packing_edit_after_trip" }]);
    h.state.order = { ...h.state.order, status: "shipped" };
    const shipped = await patch({ ...one, displayed_total: 11, packing });
    expect([shipped.status, await shipped.json()]).toEqual([409, { error: "order_not_editable", code: "OR001" }]);
  });
});
