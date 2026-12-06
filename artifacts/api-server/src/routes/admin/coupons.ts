import { Router } from "express";
import type { z } from "zod";
import type { Database } from "@workspace/supabase-types";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { CreateCouponSchema, UpdateCouponSchema } from "./schemas";

const router = Router();

type CreateCouponInput = z.infer<typeof CreateCouponSchema>;
type UpdateCouponInput = z.infer<typeof UpdateCouponSchema>;
type CouponUpdate = Database["public"]["Tables"]["coupons"]["Update"];

function normalizeId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

/**
 * Build a partial update payload containing ONLY fields explicitly provided in
 * the validated PATCH body (ORD-004). Never defaults absent keys to null/"global".
 */
export function buildCouponPatchPayload(body: UpdateCouponInput): CouponUpdate {
  const updates: CouponUpdate = {};
  if (body.code !== undefined) updates.code = body.code.toUpperCase();
  if (body.description !== undefined) updates.description = body.description;
  if (body.discount_type !== undefined) updates.discount_type = body.discount_type;
  if (body.discount_value !== undefined) updates.discount_value = body.discount_value;
  if (body.min_order_amount !== undefined) updates.min_order_amount = body.min_order_amount;
  if (body.max_uses !== undefined) updates.max_uses = body.max_uses;
  if (body.max_uses_per_user !== undefined) updates.max_uses_per_user = body.max_uses_per_user;
  if (body.scope !== undefined) updates.scope = body.scope;
  if (body.scope_ids !== undefined) updates.scope_ids = body.scope_ids;
  if (body.is_active !== undefined) updates.is_active = body.is_active;
  if (body.starts_at !== undefined) updates.starts_at = body.starts_at;
  if (body.expires_at !== undefined) updates.expires_at = body.expires_at;
  return updates;
}

// Literal GET registered before any `/admin/coupons/:id` param route so `:id`
// never shadows the bare path (SEC-003: admin list now served via service role,
// not the dropped anon public-read policy).
router.get("/admin/coupons", requireAdmin, async (req, res): Promise<void> => {
  const admin = req.admin!;
  const { data, error } = await admin
    .from("coupons")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json(data ?? []);
  return;
});

router.post(
  "/admin/coupons",
  requireAdmin,
  validate(CreateCouponSchema),
  async (req, res): Promise<void> => {
    const admin = req.admin!;
    const user = req.user!;
    const body = req.validatedBody as CreateCouponInput;
    const { data, error } = await admin
      .from("coupons")
      .insert({
        code: body.code.toUpperCase(),
        description: body.description ?? null,
        discount_type: body.discount_type,
        discount_value: body.discount_value,
        min_order_amount: body.min_order_amount ?? null,
        max_uses: body.max_uses ?? null,
        max_uses_per_user: body.max_uses_per_user ?? null,
        scope: body.scope ?? "global",
        scope_ids: body.scope_ids ?? null,
        is_active: body.is_active ?? true,
        starts_at: body.starts_at ?? null,
        expires_at: body.expires_at ?? null,
        used_count: 0,
      })
      .select("id")
      .single();

    if (error || !data) {
      sendDbError(req, res, error ?? new Error("Failed to create coupon"));
      return;
    }

    writeAudit({
      admin,
      req,
      actorId: user.id,
      action: "create_coupon",
      entityType: "coupon",
      entityId: data.id,
      details: { code: body.code.toUpperCase() },
    });

    res.status(201).json({ id: data.id });
    return;
  },
);

router.patch(
  "/admin/coupons/:id",
  requireAdmin,
  validate(UpdateCouponSchema),
  async (req, res): Promise<void> => {
    const admin = req.admin!;
    const user = req.user!;
    const rawId = normalizeId(req.params.id);
    const body = req.validatedBody as UpdateCouponInput;
    const updates = buildCouponPatchPayload(body);

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: "No fields provided to update" });
      return;
    }

    const { data, error } = await admin
      .from("coupons")
      .update(updates)
      .eq("id", rawId)
      .select("id")
      .maybeSingle();

    if (error) {
      sendDbError(req, res, error);
      return;
    }
    if (!data) {
      res.status(404).json({ error: "Coupon not found" });
      return;
    }

    writeAudit({
      admin,
      req,
      actorId: user.id,
      action: "update_coupon",
      entityType: "coupon",
      entityId: rawId,
      details: { updated_fields: Object.keys(updates) },
    });

    res.json({ success: true });
    return;
  },
);

router.delete("/admin/coupons/:id", requireAdmin, async (req, res): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const rawId = normalizeId(req.params.id);

  const { data, error } = await admin
    .from("coupons")
    .delete()
    .eq("id", rawId)
    .select("id")
    .maybeSingle();

  if (error) {
    sendDbError(req, res, error, {
      fkMessage: "Cannot delete a coupon that has been used in orders. Deactivate it instead.",
    });
    return;
  }
  if (!data) {
    res.status(404).json({ error: "Coupon not found" });
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "delete_coupon",
    entityType: "coupon",
    entityId: rawId,
    details: {},
  });

  res.json({ success: true });
  return;
});

export default router;
