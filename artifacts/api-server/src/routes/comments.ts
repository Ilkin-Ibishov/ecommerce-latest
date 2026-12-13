import { Router } from "express";
import type { z } from "zod";
import { CreateProductCommentBody } from "@workspace/api-zod";
import { validate } from "../middlewares/validate";
import type { Database } from "@workspace/supabase-types";
import { storeDb } from "../lib/store-db";
import { requireUser } from "../middlewares/requireUser";
import { param } from "../lib/param";
import { callAdminRpc, sendDbError } from "../lib/db-error";

const router = Router();

type Eligibility = "ok" | "already_reviewed" | "no_delivered_order";

// docs/rules/10-customers-and-their-data.md: a review comes from a signed-in customer with a delivered order for
// that product, one per customer per product (S12). customer_can_review() reads the store's own orders.
async function eligibility(db: ReturnType<typeof storeDb>, userId: string, productId: string): Promise<{ status: Eligibility } | { error: unknown }> {
  const { data, error } = await callAdminRpc(db, "customer_can_review", { p_user_id: userId, p_product_id: productId });
  if (error) return { error };
  return { status: data === "ok" || data === "already_reviewed" ? data : "no_delivered_order" };
}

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

router.get("/products/:productId/comments/eligibility", requireUser, async (req, res) => {
  const result = await eligibility(storeDb(req), req.authUser!.id, param(req, "productId"));
  if ("error" in result) return sendDbError(req, res, result.error);
  return res.json({ status: result.status });
});

router.post("/products/:productId/comments", requireUser, validate(CreateProductCommentBody), async (req, res) => {
  const userId = req.authUser!.id;
  const { content, rating } = req.validatedBody as z.infer<typeof CreateProductCommentBody>;
  const admin = storeDb(req);
  const productId = param(req, "productId");

  const { data: product, error: productErr } = await admin.from("products").select("id").eq("id", productId).maybeSingle();
  if (productErr) return sendDbError(req, res, productErr);
  if (!product) return res.status(404).json({ error: "Product not found" });

  const check = await eligibility(admin, userId, productId);
  if ("error" in check) return sendDbError(req, res, check.error);
  if (check.status === "already_reviewed") return res.status(409).json({ error: "review_exists" });
  if (check.status !== "ok") return res.status(403).json({ error: "review_not_eligible" });

  const insertData: Database["public"]["Tables"]["comments"]["Insert"] = {
    user_id: userId,
    product_id: productId,
    content: content.trim(),
    approved: false,
  };
  if (rating !== undefined) insertData.rating = rating;

  const { data, error } = await admin.from("comments").insert(insertData).select("id").single();
  if (error) {
    // Two posts at once: the unique index keeps one review per customer per product.
    if ((error as { code?: string }).code === "23505") return res.status(409).json({ error: "review_exists" });
    return sendDbError(req, res, error);
  }
  return res.status(201).json({ id: data.id, pending: true });
});

export default router;
