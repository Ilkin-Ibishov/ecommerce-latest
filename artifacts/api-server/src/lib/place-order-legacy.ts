import type { DbHandle } from "./store-db";
import { decrementOrderStock, incrementStock } from "./rpc";
import type { PlaceOrderInput, PlaceOrderResult } from "./place-order";

type Logger = { error: (obj: unknown, msg?: string) => void };

/** Previous checkout write path (manual compensation). Used only while `place_order` is missing on a database. */
export async function placeOrderLegacy(admin: DbHandle, input: PlaceOrderInput, log: Logger): Promise<PlaceOrderResult> {
  const { orderId, userId, couponId } = input;
  const items = input.items as Array<Record<string, any>>;
  const restock = async (why: string) => {
    for (const item of items) {
      const targetId = item.variant_id ?? item.product_id;
      await incrementStock(admin, targetId, item.quantity, orderId).catch((e) =>
        log.error({ error: e, targetId }, `Stock rollback failed after ${why}`),
      );
    }
  };
  const dropOrder = async () => {
    await admin.from("order_items").delete().eq("order_id", orderId);
    await admin.from("orders").delete().eq("id", orderId);
  };

  const lines = items.map((i) => ({ variant_id: i.variant_id ?? i.product_id, quantity: i.quantity }));
  const { error: stockError } = await decrementOrderStock(admin, orderId, lines, userId);
  if (stockError) {
    return { ok: false, status: 409, body: { error: "Out of stock", message: (stockError as any)?.message ?? "Out of stock" } };
  }

  try {
    const { error: orderError } = await admin.from("orders").insert({
      id: orderId,
      user_id: userId,
      status: "pending",
      customer_name: input.customerName,
      customer_phone: input.customerPhone,
      delivery_address: input.deliveryAddress,
      notes: input.notes,
      subtotal_azn: input.subtotal,
      discount_azn: input.discount,
      delivery_fee_azn: input.deliveryFee,
      total_azn: input.total,
      coupon_id: couponId,
    });
    if (orderError) throw orderError;
    await admin.from("order_items").insert(items.map((item) => ({ ...item, order_id: orderId })) as any);
  } catch (err) {
    await restock("order insert error");
    throw err;
  }

  await (admin as any)
    .from("order_status_history")
    .insert({ order_id: orderId, old_status: null, new_status: "pending", changed_by: userId })
    .then(undefined, (err: unknown) => log.error({ error: err, orderId }, "Failed to insert initial status history"));

  if (couponId) {
    const { data: coupon } = await admin.from("coupons").select("used_count, max_uses, max_uses_per_user").eq("id", couponId).maybeSingle();
    if (coupon?.max_uses_per_user) {
      const { count } = await admin
        .from("coupon_usages")
        .select("*", { count: "exact", head: true })
        .eq("coupon_id", couponId)
        .eq("user_id", userId);
      if ((count ?? 0) >= coupon.max_uses_per_user) {
        await dropOrder();
        await restock("per-user coupon limit");
        return { ok: false, status: 400, body: { error: "Coupon usage limit reached for your account" } };
      }
    }
    const { data: updated } = await admin
      .from("coupons")
      .update({ used_count: (coupon?.used_count ?? 0) + 1 })
      .eq("id", couponId)
      .lt("used_count", coupon?.max_uses ?? 999999)
      .select("id");
    if (!updated || updated.length === 0) {
      await dropOrder();
      await restock("coupon limit race");
      return { ok: false, status: 400, body: { error: "Coupon usage limit exceeded" } };
    }
    await admin.from("coupon_usages").insert({ coupon_id: couponId, user_id: userId, order_id: orderId });
  }
  return { ok: true };
}
