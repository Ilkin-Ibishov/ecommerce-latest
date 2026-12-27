import { Router } from "express";
import type { z } from "zod";
import { MergeCartBody } from "@workspace/api-zod";
import { validate } from "../middlewares/validate";
import { storeDb } from "../lib/store-db";
import { requireUser } from "../middlewares/requireUser";
import { sendDbError } from "../lib/db-error";
import { cartEntryKey, mergeGuestCart, type CartEntry } from "../lib/cart-merge";

const router = Router();

function toCartEntry(item: { product_id: string; variant_id?: string | null; quantity: number }): CartEntry {
  return {
    product_id: item.product_id,
    ...(item.variant_id ? { variant_id: item.variant_id } : {}),
    quantity: item.quantity,
  };
}

router.post("/cart/merge", requireUser, validate(MergeCartBody), async (req, res): Promise<void> => {
  const user = { id: req.authUser!.id };
  const { session_id } = req.validatedBody as z.infer<typeof MergeCartBody>;
  const admin = storeDb(req);

  const { data: guestItems, error: guestErr } = await admin
    .from("cart_items")
    .select("*")
    .eq("session_id", session_id)
    .is("user_id", null);
  if (guestErr) { sendDbError(req, res, guestErr, { logMessage: "Failed to load guest cart" }); return; }
  if (!guestItems?.length) { res.json({ merged: 0 }); return; }

  const { data: userItems, error: userErr } = await admin
    .from("cart_items")
    .select("product_id, variant_id, quantity, id")
    .eq("user_id", user.id);
  if (userErr) { sendDbError(req, res, userErr, { logMessage: "Failed to load user cart" }); return; }

  const userMap = new Map((userItems ?? []).map((i) => [cartEntryKey(i), i]));
  const merged = mergeGuestCart(
    (userItems ?? []).map((i) => toCartEntry(i)),
    guestItems.map((i) => toCartEntry(i)),
  );
  const mergedByKey = new Map(merged.mergedCart.map((entry) => [cartEntryKey(entry), entry]));
  const guestKeys = new Set(guestItems.map((i) => cartEntryKey(i)));

  // C3: abort before deleting guest cart if any update/insert fails.
  for (const key of guestKeys) {
    const entry = mergedByKey.get(key)!;
    const existing = userMap.get(key);
    if (existing) {
      const { error: updErr } = await admin.from("cart_items").update({ quantity: entry.quantity }).eq("id", existing.id);
      if (updErr) { sendDbError(req, res, updErr, { logMessage: "Failed to update cart item during merge" }); return; }
    } else {
      const { error: insErr } = await admin.from("cart_items").insert({
        user_id: user.id,
        product_id: entry.product_id,
        variant_id: entry.variant_id ?? null,
        quantity: entry.quantity,
      });
      if (insErr) { sendDbError(req, res, insErr, { logMessage: "Failed to insert cart item during merge" }); return; }
    }
  }

  const { error: delErr } = await admin.from("cart_items").delete().eq("session_id", session_id).is("user_id", null);
  if (delErr) { sendDbError(req, res, delErr, { logMessage: "Failed to clear guest cart after merge" }); return; }

  res.json({ merged: guestItems.length });
});

router.get("/cart", requireUser, async (req, res): Promise<void> => {
  const user = { id: req.authUser!.id };
  const admin = storeDb(req);
  const { data, error } = await admin
    .from("cart_items")
    .select("id, quantity, variant_id, products(id, slug, price, product_images(*), product_translations(*))")
    .eq("user_id", user.id);
  if (error) { sendDbError(req, res, error, { logMessage: "Failed to load cart" }); return; }

  res.json(data ?? []);
});

export default router;
