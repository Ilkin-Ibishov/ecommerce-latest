import { Router } from "express";
import type { z } from "zod";
import { AddToWishlistBody } from "@workspace/api-zod";
import { validate } from "../middlewares/validate";
import { storeDb } from "../lib/store-db";
import { requireUser } from "../middlewares/requireUser";
import { param } from "../lib/param";
import { sendDbError } from "../lib/db-error";

const router = Router();

router.get("/wishlist", requireUser, async (req, res) => {
  const user = { id: req.authUser!.id };

  const admin = storeDb(req);
  const { data } = await admin
    .from("wishlists")
    .select("id, product_id, created_at, products(id, slug, status, price, product_images(*), product_translations(*))")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  return res.json(data ?? []);
});

router.post("/wishlist", requireUser, validate(AddToWishlistBody), async (req, res) => {
  const user = { id: req.authUser!.id };

  const { product_id } = req.validatedBody as z.infer<typeof AddToWishlistBody>;

  const admin = storeDb(req);
  const { data, error } = await admin
    .from("wishlists")
    .upsert({ user_id: user.id, product_id }, { onConflict: "user_id,product_id", ignoreDuplicates: true })
    .select("id")
    .single();

  if (error) return sendDbError(req, res, error);
  return res.status(201).json({ id: data?.id });
});

router.delete("/wishlist/:productId", requireUser, async (req, res) => {
  const user = { id: req.authUser!.id };

  const admin = storeDb(req);
  const productId = param(req, "productId");
  await admin
    .from("wishlists")
    .delete()
    .eq("user_id", user.id)
    .eq("product_id", productId);

  return res.json({ success: true });
});

export default router;
