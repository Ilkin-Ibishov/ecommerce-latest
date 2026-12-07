import { Router } from "express";
import type { Database } from "@workspace/supabase-types";
import { storeDb } from "../lib/store-db";
import { requireUser } from "../middlewares/requireUser";
import { param } from "../lib/param";
import { sendDbError } from "../lib/db-error";

const router = Router();

router.get("/products/:productId/comments", async (req, res) => {
  const admin = storeDb(req);
  const productId = param(req, "productId");
  const { data } = await admin
    .from("comments")
    .select("id, content, rating, created_at, users(full_name)")
    .eq("product_id", productId)
    .eq("approved", true)
    .order("created_at", { ascending: false })
    .limit(50);
  return res.json(data ?? []);
});

router.post("/products/:productId/comments", requireUser, async (req, res) => {
  const user = { id: req.authUser!.id };

  const { content, rating } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: "Content required" });
  if (rating !== undefined && (typeof rating !== "number" || rating < 1 || rating > 5)) {
    return res.status(400).json({ error: "Rating must be 1–5" });
  }

  const admin = storeDb(req);
  const productId = param(req, "productId");
  const insertData: Database["public"]["Tables"]["comments"]["Insert"] = {
    user_id: user.id,
    product_id: productId,
    content: content.trim(),
    approved: false,
  };
  if (rating !== undefined) insertData.rating = rating;

  const { data, error } = await admin
    .from("comments")
    .insert(insertData)
    .select("id")
    .single();

  if (error) return sendDbError(req, res, error);
  return res.status(201).json({ id: data.id, pending: true });
});

export default router;
