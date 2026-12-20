import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { loginTestUser, type AuthSession } from "../helpers/auth";
import { generatePhone } from "../helpers/isolation";
import { serviceClient } from "../helpers/store.js";
import { createCourier, giveOrderCourier, removeCourier } from "../helpers/courier.js";

/**
 * Delivery cost integration tests (spec §11).
 * Runs in CI serial tier against live Supabase and running API.
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
const db = serviceClient();

let adminSession: AuthSession;
let originalSettings: DeliverySettings | null = null;
let productId = "";
let productPrice = 0;

interface DeliverySettings {
  delivery_fee_azn: number | null;
  free_delivery_threshold_azn: number | null;
}
interface PlaceOrderBody {
  orderId: string;
  delivery_fee: number | null;
  error?: string;
}

const ANY_ROW = "00000000-0000-0000-0000-000000000000";

/** Set the shop-wide delivery settings; afterAll puts the originals back. */
async function setShopSettings(fee: number | null, threshold: number | null = null) {
  const { error } = await db
    .from("site_settings")
    .update({ delivery_fee_azn: fee, free_delivery_threshold_azn: threshold })
    .neq("id", ANY_ROW);
  if (error) throw new Error(`site_settings update: ${error.message}`);
}

/** Place an order through POST /orders as a fresh customer. */
async function placeOrder(displayedFee?: number) {
  const phone = generatePhone();
  const session = await loginTestUser(ORIGIN, phone);
  const res = await fetch(`${ORIGIN}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.accessToken}` },
    body: JSON.stringify({
      items: [{ product_id: productId, quantity: 1 }],
      customer_name: "Customer",
      customer_phone: phone,
      delivery_address: "Baku, Nizami 10",
      displayed_total: productPrice,
      ...(displayedFee !== undefined ? { displayed_delivery_fee: displayedFee } : {}),
    }),
  });
  return { res, body: (await res.json()) as PlaceOrderBody, userId: session.userId };
}

async function createCustomer(fullName = "Test Customer"): Promise<{ id: string; phone: string }> {
  const phone = generatePhone();
  const { data, error } = await db.auth.admin.createUser({ phone, phone_confirm: true });
  if (error || !data.user) throw new Error(`auth createUser: ${error?.message}`);
  const { error: upErr } = await db.from("users").upsert({ id: data.user.id, phone, full_name: fullName }, { onConflict: "id" });
  if (upErr) throw new Error(`users upsert: ${upErr.message}`);
  return { id: data.user.id, phone };
}

async function insertOrder(userId: string, phone: string, fee: number | null = null, status = "pending") {
  const subtotal = 50;
  const discount = 10;
  const total = fee !== null ? subtotal - discount + fee : subtotal - discount;
  const { data, error } = await db
    .from("orders")
    .insert({
      user_id: userId,
      customer_name: "Customer",
      customer_phone: phone,
      delivery_address: "Baku, Nizami 10",
      subtotal_azn: subtotal,
      discount_azn: discount,
      delivery_fee_azn: fee,
      total_azn: total,
      status: status as any,
    })
    .select("id, subtotal_azn, discount_azn, delivery_fee_azn, total_azn, status")
    .single();
  if (error) throw new Error(`insert order: ${error.message}`);
  return data;
}

function adminPatch(path: string, body: any) {
  return fetch(`${ORIGIN}/api${path}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminSession.accessToken}` },
    body: JSON.stringify(body),
  });
}

describe("Delivery cost at confirmation serial integration suite", () => {
  beforeAll(async () => {
    adminSession = await loginTestUser(ORIGIN, "+994550000001");

    const { data: settings } = await db.from("site_settings").select("delivery_fee_azn, free_delivery_threshold_azn").limit(1).maybeSingle();
    originalSettings = settings
      ? { delivery_fee_azn: settings.delivery_fee_azn ?? null, free_delivery_threshold_azn: settings.free_delivery_threshold_azn ?? null }
      : null;

    const { data: product } = await db
      .from("products")
      .select("id, price, product_variants(price, is_default)")
      .eq("slug", "test-product-1")
      .single();
    if (!product) throw new Error("test-product-1 not found; seed products before running this suite");
    const variants = product.product_variants ?? [];
    const def = variants.find((v) => v.is_default) ?? variants[0];
    productId = product.id;
    productPrice = def ? Number(def.price) : Number(product.price);
    await db.rpc("increment_stock", { p_product_id: productId, p_qty: 20 });
  });

  afterAll(async () => {
    if (originalSettings) await setShopSettings(originalSettings.delivery_fee_azn, originalSettings.free_delivery_threshold_azn);
  });

  it("an order is placed with the fee NULL; total_azn equals subtotal_azn - discount_azn", async () => {
    await setShopSettings(null);
    const { res, body } = await placeOrder();
    expect(res.status).toBe(201);
    expect(body.delivery_fee).toBeNull();
    const { data: order } = await db.from("orders").select("delivery_fee_azn, subtotal_azn, discount_azn, total_azn").eq("id", body.orderId).single();
    expect(order!.delivery_fee_azn).toBeNull();
    expect(Number(order!.total_azn)).toBe(Number(order!.subtotal_azn) - Number(order!.discount_azn));
  });

  it("POST /orders answers 409 total_changed when displayed_delivery_fee differs from the server's, and when none was sent but the shop has a fee", async () => {
    await setShopSettings(5);
    const wrongFee = await placeOrder(3);
    expect(wrongFee.res.status).toBe(409);
    expect(wrongFee.body.error).toBe("total_changed");
    expect(wrongFee.body.delivery_fee).toBe(5);

    const noFee = await placeOrder();
    expect(noFee.res.status).toBe(409);
    expect(noFee.body.error).toBe("total_changed");

    const rightFee = await placeOrder(5);
    expect(rightFee.res.status).toBe(201);
  });

  it("the fee is set to 7.50 on confirmation; total_azn moves by exactly 7.50 and the audit entry carries the change", async () => {
    const cust = await createCustomer();
    const order = await insertOrder(cust.id, cust.phone, null);
    const res = await adminPatch(`/admin/orders/${order.id}/status`, { delivery_fee_azn: "7.50", status: "phone_verified" });
    expect(res.status).toBe(200);

    const { data: updated } = await db.from("orders").select("delivery_fee_azn, total_azn, status").eq("id", order.id).single();
    expect(Number(updated!.delivery_fee_azn)).toBe(7.5);
    expect(Number(updated!.total_azn)).toBe(Number(order.total_azn) + 7.5);
    expect(updated!.status).toBe("phone_verified");

    const { data: audit } = await db.from("audit_log").select("action, changes").eq("entity_id", order.id).eq("action", "set_delivery_fee");
    expect(audit).toHaveLength(1);
    expect(audit![0].changes).toMatchObject({ old_fee: null, new_fee: 7.5, old_total: Number(order.total_azn), new_total: Number(order.total_azn) + 7.5 });
  });

  it("the fee is set to 0; the order reads as no fee, not as not yet set, and no aggregate counts it with the NULL ones", async () => {
    const cust = await createCustomer();
    const order = await insertOrder(cust.id, cust.phone, null);
    const res = await adminPatch(`/admin/orders/${order.id}/status`, { delivery_fee_azn: "0.00" });
    expect(res.status).toBe(200);

    const { data: updated } = await db.from("orders").select("delivery_fee_azn, total_azn").eq("id", order.id).single();
    expect(Number(updated!.delivery_fee_azn)).toBe(0);
    expect(Number(updated!.total_azn)).toBe(Number(order.total_azn));

    const { count: nullCount } = await db.from("orders").select("id", { count: "exact", head: true }).eq("id", order.id).is("delivery_fee_azn", null);
    expect(nullCount).toBe(0);
  });

  it("a fee written while pending queues one delivery_fee_set; the same fee written again queues none", async () => {
    const cust = await createCustomer();
    const order = await insertOrder(cust.id, cust.phone, null);
    const feeMessages = async () => {
      await new Promise((r) => setTimeout(r, 1500)); // queueNotification is fire-and-forget
      const { data } = await db.from("notifications").select("id").eq("type", "delivery_fee_set").eq("payload->>order_id", order.id);
      return data?.length ?? 0;
    };

    expect((await adminPatch(`/admin/orders/${order.id}/status`, { delivery_fee_azn: "7.50" })).status).toBe(200);
    expect(await feeMessages()).toBe(1);

    expect((await adminPatch(`/admin/orders/${order.id}/status`, { delivery_fee_azn: "7.50" })).status).toBe(200);
    expect(await feeMessages()).toBe(1);
  });

  it("a fee is refused on a delivered order and on a cancelled one", async () => {
    const cust = await createCustomer();
    const delivered = await insertOrder(cust.id, cust.phone, 5, "delivered");
    const cancelled = await insertOrder(cust.id, cust.phone, null, "cancelled");

    const res1 = await adminPatch(`/admin/orders/${delivered.id}/status`, { delivery_fee_azn: "10.00" });
    expect(res1.status).toBe(409);
    expect(((await res1.json()) as any).error).toBe("fee_closed");

    const res2 = await adminPatch(`/admin/orders/${cancelled.id}/status`, { delivery_fee_azn: "10.00" });
    expect(res2.status).toBe(409);
    expect(((await res2.json()) as any).error).toBe("fee_closed");
  });

  it("a fee is refused below 0 and at three decimals", async () => {
    const cust = await createCustomer();
    const order = await insertOrder(cust.id, cust.phone, null);

    const resNegative = await adminPatch(`/admin/orders/${order.id}/status`, { delivery_fee_azn: "-5.00" });
    expect(resNegative.status).toBe(400);

    const resThreeDecimals = await adminPatch(`/admin/orders/${order.id}/status`, { delivery_fee_azn: "7.555" });
    expect(resThreeDecimals.status).toBe(400);
  });

  it("ready_for_dispatch, shipped and delivered are each refused while the fee is NULL, and accepted once it is 0", async () => {
    const cust = await createCustomer();
    const order = await insertOrder(cust.id, cust.phone, null, "pending");
    expect((await adminPatch(`/admin/orders/${order.id}/status`, { status: "phone_verified" })).status).toBe(200);
    // A store with a courier needs one on a method-less delivery order (DL023); other files keep couriers here.
    const courierId = await createCourier();
    try {
      await giveOrderCourier(order.id, courierId);

      const resNull = await adminPatch(`/admin/orders/${order.id}/status`, { status: "ready_for_dispatch" });
      expect(resNull.status).toBe(409);
      expect(((await resNull.json()) as { error?: string }).error).toBe("delivery_fee_required");

      expect((await adminPatch(`/admin/orders/${order.id}/status`, { delivery_fee_azn: "0.00", status: "ready_for_dispatch" })).status).toBe(200);
      expect((await adminPatch(`/admin/orders/${order.id}/status`, { status: "shipped" })).status).toBe(200);
      expect((await adminPatch(`/admin/orders/${order.id}/status`, { status: "delivered" })).status).toBe(200);
    } finally {
      await removeCourier(courierId);
    }
  });

  it("the database refuses the same transition when the route is bypassed — service client moves a NULL-fee order straight to shipped and CHECK raises", async () => {
    const cust = await createCustomer();
    const order = await insertOrder(cust.id, cust.phone, null);
    const { error } = await db.from("orders").update({ status: "shipped" } as any).eq("id", order.id);
    expect(error?.code).toBe("23514");
  });

  it("cancelled and refused_at_delivery are reachable along the valid status transition path", async () => {
    const cust = await createCustomer();
    const order1 = await insertOrder(cust.id, cust.phone, null);
    const res1 = await adminPatch(`/admin/orders/${order1.id}/status`, { status: "cancelled", cancel_reason: "Fee test" });
    expect(res1.status).toBe(200);

    const order2 = await insertOrder(cust.id, cust.phone, null);
    expect((await adminPatch(`/admin/orders/${order2.id}/status`, { status: "phone_verified" })).status).toBe(200);
    const courierId = await createCourier();
    try {
      await giveOrderCourier(order2.id, courierId);
      expect((await adminPatch(`/admin/orders/${order2.id}/status`, { delivery_fee_azn: "0.00", status: "ready_for_dispatch" })).status).toBe(200);
      expect((await adminPatch(`/admin/orders/${order2.id}/status`, { status: "shipped" })).status).toBe(200);
      const res2 = await adminPatch(`/admin/orders/${order2.id}/status`, { status: "refused_at_delivery" });
      expect(res2.status).toBe(200);
    } finally {
      await removeCourier(courierId);
    }
  });

  it("raising the shop-wide setting later does not move any stored order's fee or total", async () => {
    const cust = await createCustomer();
    const order = await insertOrder(cust.id, cust.phone, 5);
    const { data: initial } = await db.from("orders").select("delivery_fee_azn, total_azn").eq("id", order.id).single();

    await setShopSettings(20); // afterAll restores the original value
    const { data: after } = await db.from("orders").select("delivery_fee_azn, total_azn").eq("id", order.id).single();
    expect(after).toEqual(initial);
  });

  it("revenue and the margin report are unchanged by a fee, and a NULL fee is not read as 0", async () => {
    await setShopSettings(null);
    const { res: placed, body: placedBody } = await placeOrder();
    expect(placed.status).toBe(201);
    const window = `startDate=2000-01-01&endDate=2100-01-01`;
    const margins = async () => {
      const res = await fetch(`${ORIGIN}/api/admin/reports/margins?${window}`, {
        headers: { Authorization: `Bearer ${adminSession.accessToken}` },
      });
      expect(res.status).toBe(200);
      return (await res.json()) as { total_revenue: number };
    };

    const before = await margins();
    const feeRes = await adminPatch(`/admin/orders/${placedBody.orderId}/status`, { delivery_fee_azn: "15.00" });
    expect(feeRes.status).toBe(200);
    const after = await margins();
    expect(after.total_revenue).toBe(before.total_revenue);

    // A second order that never got a fee still reads NULL, not 0.
    const { res: second, body: secondBody } = await placeOrder();
    expect(second.status).toBe(201);
    const { data: nullOrder } = await db.from("orders").select("delivery_fee_azn").eq("id", secondBody.orderId).single();
    expect(nullOrder!.delivery_fee_azn).toBeNull();
  });
});
