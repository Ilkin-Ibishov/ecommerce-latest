import { describe, it, expect, vi, beforeEach } from "vitest";
import { mergeGuestCart, MAX_QUANTITY } from "../../src/lib/cart-merge";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
}));

vi.mock("../../src/lib/store-db", () => ({
  storeDb: () => mocks.mockAdmin,
}));
vi.mock("../../src/middlewares/requireUser", () => ({
  requireUser: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.authUser = { id: "user-1" };
    next();
  },
}));
vi.mock("../../src/middlewares/validate", () => ({
  validate: () => (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.validatedBody = req.body;
    next();
  },
}));

import cartRouter from "../../src/routes/cart";

beforeEach(() => vi.clearAllMocks());

describe("mergeGuestCart with variants (#754 Phase 3)", () => {
  it("keeps distinct variants of the same product as separate lines", () => {
    const res = mergeGuestCart(
      [{ product_id: "teddy", variant_id: "v-30", quantity: 2 }],
      [{ product_id: "teddy", variant_id: "v-50", quantity: 1 }],
    );
    expect(res.mergedCart).toEqual([
      { product_id: "teddy", variant_id: "v-30", quantity: 2 },
      { product_id: "teddy", variant_id: "v-50", quantity: 1 },
    ]);
  });

  it("adds quantities for matching product+variant and caps at MAX_QUANTITY", () => {
    const res = mergeGuestCart(
      [{ product_id: "teddy", variant_id: "v-30", quantity: 60 }],
      [{ product_id: "teddy", variant_id: "v-30", quantity: 55 }],
    );
    expect(res.mergedCart).toEqual([
      { product_id: "teddy", variant_id: "v-30", quantity: MAX_QUANTITY },
    ]);
  });

  it("sums duplicate rows inside userCart instead of overwriting (C3)", () => {
    const res = mergeGuestCart(
      [
        { product_id: "teddy", variant_id: "v-30", quantity: 2 },
        { product_id: "teddy", variant_id: "v-30", quantity: 3 },
      ],
      [{ product_id: "teddy", variant_id: "v-30", quantity: 1 }],
    );
    expect(res.mergedCart).toEqual([
      { product_id: "teddy", variant_id: "v-30", quantity: 6 },
    ]);
  });
});

describe("POST /cart/merge error safety (C3)", () => {
  async function invokeMerge() {
    const stack = (cartRouter as unknown as {
      stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } }>;
    }).stack;
    const layer = stack.find((l) => l.route?.path === "/cart/merge" && l.route.methods.post)!;
    let status = 200;
    let body: unknown = null;
    const req = { method: "POST", body: { session_id: "sess-1" }, params: {}, query: {}, headers: {}, log: { error: vi.fn() } };
    const res = {
      status(c: number) { status = c; return this; },
      json(b: unknown) { body = b; return this; },
    };
    for (const h of layer.route!.stack) {
      let calledNext = false;
      await h.handle(req, res, () => { calledNext = true; });
      if (!calledNext && h !== layer.route!.stack[layer.route!.stack.length - 1]) break;
    }
    return { status, body };
  }

  it("answers an error and does no table write when the merge fails", async () => {
    const from = vi.fn();
    mocks.mockAdmin = { from, rpc: async () => ({ data: null, error: { message: "conflict", code: "23505" } }) };

    const { status } = await invokeMerge();
    expect(status).toBeGreaterThanOrEqual(400);
    expect(from).not.toHaveBeenCalled();
  });

  // #785: the merge is one merge_guest_cart call (supabase/tests/merge_guest_cart.test.sql proves the SQL), so a
  // failure writes nothing and a retry cannot double. The fake has both the old table verbs and the rpc: against
  // the old row-by-row route the second write fails after the first landed, and the retry doubles it.
  it("a failed merge writes nothing, and the retry merges exactly once", async () => {
    type Row = { id: string; user_id: string | null; product_id: string; variant_id: string; quantity: number };
    let rows: Row[] = [
      { id: "u1", user_id: "user-1", product_id: "teddy", variant_id: "v-30", quantity: 2 },
      { id: "g1", user_id: null, product_id: "teddy", variant_id: "v-30", quantity: 1 },
      { id: "g2", user_id: null, product_id: "teddy", variant_id: "v-50", quantity: 4 },
    ];
    let failures = 1;
    const fail = () => (failures-- > 0 ? { message: "connection lost" } : null);
    const guests = () => rows.filter((r) => r.user_id === null);
    const mine = () => rows.filter((r) => r.user_id !== null);
    mocks.mockAdmin = {
      rpc: async (fn: string, args: { p_session_id: string; p_user_id: string }) => {
        expect([fn, args]).toEqual(["merge_guest_cart", { p_session_id: "sess-1", p_user_id: "user-1" }]);
        const error = fail();
        if (error) return { data: null, error };
        const moved = guests();
        for (const g of moved) {
          const line = mine().find((r) => r.variant_id === g.variant_id);
          if (line) line.quantity += g.quantity;
          else rows.push({ ...g, id: `new-${g.id}`, user_id: args.p_user_id });
        }
        rows = rows.filter((r) => !moved.includes(r));
        return { data: moved.length, error: null };
      },
      from: () => ({
        select: () => ({
          eq: (column: string) =>
            column === "session_id"
              ? { is: async () => ({ data: guests().map((r) => ({ ...r })), error: null }) }
              : Promise.resolve({ data: mine().map((r) => ({ ...r })), error: null }),
        }),
        update: (values: { quantity: number }) => ({
          eq: async (_column: string, id: string) => {
            rows.find((r) => r.id === id)!.quantity = values.quantity;
            return { error: null };
          },
        }),
        insert: async (row: Omit<Row, "id">) => {
          const error = fail();
          if (!error) rows.push({ ...row, id: "inserted" });
          return { error };
        },
        delete: () => ({ eq: () => ({ is: async () => { rows = mine(); return { error: null }; } }) }),
      }),
    };

    const before = structuredClone(rows);
    expect((await invokeMerge()).status).toBeGreaterThanOrEqual(500);
    expect(rows).toEqual(before);

    expect(await invokeMerge()).toEqual({ status: 200, body: { merged: 2 } });
    expect(rows.map((r) => [r.user_id, r.variant_id, r.quantity])).toEqual([
      ["user-1", "v-30", 3],
      ["user-1", "v-50", 4],
    ]);
  });
});
