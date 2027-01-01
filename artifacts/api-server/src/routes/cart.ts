import { Router } from "express";
import type { z } from "zod";
import { MergeCartBody } from "@workspace/api-zod";
import { validate } from "../middlewares/validate";
import { storeDb } from "../lib/store-db";
import { requireUser } from "../middlewares/requireUser";
import { callAdminRpc, sendDbError } from "../lib/db-error";

const router = Router();

router.post("/cart/merge", requireUser, validate(MergeCartBody), async (req, res): Promise<void> => {
  const { session_id } = req.validatedBody as z.infer<typeof MergeCartBody>;

  // #785: one transaction, so a failed merge changes nothing and a retry cannot double quantities.
  const { data, error } = await callAdminRpc(storeDb(req), "merge_guest_cart", {
    p_session_id: session_id,
    p_user_id: req.authUser!.id,
  });
  if (error) { sendDbError(req, res, error, { logMessage: "Failed to merge guest cart" }); return; }

  res.json({ merged: Number(data) || 0 });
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
