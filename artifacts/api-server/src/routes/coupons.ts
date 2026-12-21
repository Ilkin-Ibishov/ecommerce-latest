import { Router } from "express";
import type { z } from "zod";
import { ValidateCouponBody } from "@workspace/api-zod";
import { validate } from "../middlewares/validate";
import { storeDb } from "../lib/store-db";
import { calculateDiscount } from "../lib/coupon-calc";
import { couponValidateRateLimit } from "../middlewares/rateLimits";
import { reportRequestError } from "../lib/observability";

const router = Router();

router.post("/coupons/validate", couponValidateRateLimit, validate(ValidateCouponBody), async (req, res) => {
  const { code, subtotal, items } = req.validatedBody as z.infer<typeof ValidateCouponBody>;

  const admin = storeDb(req);
  const { data: coupon } = await admin
    .from("coupons")
    .select("*")
    .eq("code", code.trim().toUpperCase())
    .eq("is_active", true)
    .maybeSingle();

  if (!coupon) return res.status(400).json({ error: "Invalid or expired coupon", code: "coupon_not_found" });

  const now = new Date();
  if (coupon.expires_at && new Date(coupon.expires_at) <= now) {
    return res.status(400).json({ error: "Coupon has expired", code: "coupon_expired" });
  }
  if (coupon.max_uses && coupon.used_count >= coupon.max_uses) {
    return res.status(400).json({ error: "Coupon usage limit reached", code: "coupon_usage_limit" });
  }

  // S13: gift box lines are left out of the discount, as the order quote does.
  let boxTotal = 0;
  if (items && items.length > 0) {
    const ids = [...new Set(items.map((i) => i.product_id))];
    const { data: boxes, error: boxErr } = await admin.from("products").select("id").in("id", ids).eq("kind", "bundle");
    if (boxErr) {
      reportRequestError(req, boxErr, "Could not check the cart");
      return res.status(500).json({ error: "Could not check the cart" });
    }
    const boxIds = new Set((boxes ?? []).map((b) => b.id as string));
    boxTotal = items.filter((i) => boxIds.has(i.product_id)).reduce((sum, i) => sum + i.line_total, 0);
  }

  const result = calculateDiscount(
    {
      discount_type: coupon.discount_type as "percentage" | "fixed",
      discount_value: coupon.discount_value,
      min_order_amount: coupon.min_order_amount,
    },
    subtotal,
    subtotal - boxTotal,
  );
  if (!result.ok) {
    res.status(400).json({ error: result.error, code: result.code, min_order_amount: result.min_order_amount });
    return;
  }

  return res.json({
    id: coupon.id,
    code: coupon.code,
    description: coupon.description,
    discount_type: coupon.discount_type,
    discount_value: coupon.discount_value,
    discount_amount: result.discount_amount,
  });
});

export default router;
