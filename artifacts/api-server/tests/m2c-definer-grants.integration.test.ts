import { describe, it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";

/**
 * The M2c definer functions must not be callable with the public anon key
 * (migration 20261111100000). Before it, anyone could drain stock through
 * /rest/v1/rpc/decrement_order_stock and fulfil any reservation. S4 dropped decrement_order_stock: an online
 * order holds its stock through place_order and takes it at courier assignment (set_order_status), so those two are
 * checked in its place, with the courier unit actions.
 * A permission error comes back before the function body runs, so random ids are fine.
 */
const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const id = "00000000-0000-0000-0000-000000000000";

describe("M2c definer functions are closed to anon", () => {
  it("place_order", async () => {
    const { error } = await anon.rpc("place_order", {
      p_order_id: id, p_user_id: id, p_customer_name: "x", p_customer_phone: "x", p_delivery_address: "x",
      p_subtotal: 0, p_discount: 0, p_total: 0, p_items: [],
    });
    expect(error?.code).toBe("42501");
  });

  it("set_order_status", async () => {
    const { error } = await anon.rpc("set_order_status", { p_order: id, p_status: "cancelled", p_actor: id });
    expect(error?.code).toBe("42501");
  });

  it("receive_courier_units", async () => {
    const { error } = await anon.rpc("receive_courier_units", { p_item_id: id, p_quantity: 1, p_actor_id: id });
    expect(error?.code).toBe("42501");
  });

  it("fulfil_reservation", async () => {
    const { error } = await anon.rpc("fulfil_reservation", { p_reservation_id: id, p_actor_id: id, p_final_payment: 0 });
    expect(error?.code).toBe("42501");
  });
});
