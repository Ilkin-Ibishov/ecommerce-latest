import { Router } from "express";
import type { z } from "zod";
import { MergeCartBody } from "@workspace/api-zod";
import { validate } from "../middlewares/validate";
import { storeDb } from "../lib/store-db";
import { requireUser } from "../middlewares/requireUser";
import { cartEntryKey, mergeGuestCart, type CartEntry } from "../lib/cart-merge";

const router = Router();

function toCartEntry(item: { product_id: string; variant_id?: string | null; quantity: number }): CartEntry {
  return {
    product_id: item.product_id,
    ...(item.variant_id ? { variant_id: item.variant_id } : {}),
    quantity: item.quantity,
  };
}

router.post("/cart/merge", requireUser, validate(MergeCartBody), async (req, res) => {
  const user = { id: req.authUser!.id };
  const { session_id } = req.validatedBody as z.infer<typeof MergeCartBody>;
  const admin = storeDb(req);

  const { data: guestItems } = await admin
    .from("cart_items")
    .select("*")
    .eq("session_id", session_id)
    .is("user_id", null);

  if (!guestItems?.length) return res.json({ merged: 0 });

  const { data: userItems } = await admin
    .from("cart_items")
    .select("product_id, variant_id, quantity, id")
    .eq("user_id", user.id);

  const userMap = new Map((userItems ?? []).map((i) => [cartEntryKey(i), i]));
  const merged = mergeGuestCart(
    (userItems ?? []).map((i) => toCartEntry(i)),
    guestItems.map((i) => toCartEntry(i)),
  );
  const mergedByKey = new Map(merged.mergedCart.map((entry) => [cartEntryKey(entry), entry]));
  const guestKeys = new Set(guestItems.map((i) => cartEntryKey(i)));

  for (const key of guestKeys) {
    const entry = mergedByKey.get(key)!;
    const existing = userMap.get(key);
    if (existing) {
      await admin.from("cart_items").update({ quantity: entry.quantity }).eq("id", existing.id);
    } else {
      await admin.from("cart_items").insert({
        user_id: user.id,
        product_id: entry.product_id,
        variant_id: entry.variant_id ?? null,
        quantity: entry.quantity,
      });
    }
  }

  await admin.from("cart_items").delete().eq("session_id", session_id).is("user_id", null);
  return res.json({ merged: guestItems.length });
});

router.get("/cart", requireUser, async (req, res) => {
  const user = { id: req.authUser!.id };
  const admin = storeDb(req);
  const { data } = await admin
    .from("cart_items")
    .select("id, quantity, variant_id, products(id, slug, price, product_images(*), product_translations(*))")
    .eq("user_id", user.id);

  return res.json(data ?? []);
});

export default router;
