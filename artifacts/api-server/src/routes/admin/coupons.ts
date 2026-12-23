import { Router } from "express";
import type { z } from "zod";
import type { Database } from "@workspace/supabase-types";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { validate } from "../../middlewares/validate";
import { writeAudit } from "../../lib/audit";
import { auditLabel } from "../../lib/audit-label";
import { sendDbError } from "../../lib/db-error";
import { escapeIlike, parsePaginationQuery, quotePostgrestValue } from "../../lib/pagination";
import { CreateCouponSchema, UpdateCouponSchema } from "./schemas";
import { dateOnlyToBakuEndOfDayIso } from "@workspace/common";

const router = Router();

type CreateCouponInput = z.infer<typeof CreateCouponSchema>;
type UpdateCouponInput = z.infer<typeof UpdateCouponSchema>;
type CouponUpdate = Database["public"]["Tables"]["coupons"]["Update"];

/**
 * Convert date-only expiry strings (`YYYY-MM-DD`) to end-of-day Asia/Baku
 * (`23:59:59.999+04:00` → ISO UTC) so coupons remain valid throughout the
 * chosen expiry date (ORD-015).
 */
export function normalizeCouponExpiresAt(value: string | null | undefined): string | null | undefined {
  if (value === undefined || value === null) return value;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return dateOnlyToBakuEndOfDayIso(trimmed) ?? trimmed;
}

function validateCouponDates(
  data: { starts_at?: string | null; expires_at?: string | null },
  ctx: { addIssue: (issue: { code: "custom"; path: string[]; message: string }) => void },
): void {
  const startRaw = typeof data.starts_at === "string" ? data.starts_at.trim() : "";
  const expNormalized = normalizeCouponExpiresAt(data.expires_at);
  const expRaw = typeof expNormalized === "string" ? expNormalized.trim() : "";

  const startMs = startRaw ? Date.parse(startRaw) : NaN;
  if (startRaw && Number.isNaN(startMs)) {
    ctx.addIssue({ code: "custom", path: ["starts_at"], message: "Invalid starts_at date" });
  }
  const expMs = expRaw ? Date.parse(expRaw) : NaN;
  if (expRaw && Number.isNaN(expMs)) {
    ctx.addIssue({ code: "custom", path: ["expires_at"], message: "Invalid expires_at date" });
  }
  if (startRaw && expRaw && !Number.isNaN(startMs) && !Number.isNaN(expMs) && expMs <= startMs) {
    ctx.addIssue({ code: "custom", path: ["expires_at"], message: "expires_at must be after starts_at" });
  }
}

const ValidatedCreateCouponSchema = CreateCouponSchema.superRefine((data, ctx) => {
  if (!Number.isFinite(data.discount_value) || data.discount_value <= 0) {
    ctx.addIssue({
      code: "custom",
      path: ["discount_value"],
      message: "Discount value must be greater than zero",
    });
  } else if (data.discount_type === "percentage" && data.discount_value > 100) {
    ctx.addIssue({
      code: "custom",
      path: ["discount_value"],
      message: "Percentage discount cannot exceed 100",
    });
  }
  if (
    data.min_order_amount !== null &&
    data.min_order_amount !== undefined &&
    (!Number.isFinite(data.min_order_amount) || data.min_order_amount < 0)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["min_order_amount"],
      message: "Minimum order amount must be non-negative",
    });
  }
  if (
    data.max_uses !== null &&
    data.max_uses !== undefined &&
    (!Number.isInteger(data.max_uses) || data.max_uses <= 0)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["max_uses"],
      message: "Max uses must be a positive integer",
    });
  }
  if (
    data.max_uses_per_user !== null &&
    data.max_uses_per_user !== undefined &&
    (!Number.isInteger(data.max_uses_per_user) || data.max_uses_per_user <= 0)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["max_uses_per_user"],
      message: "Max uses per user must be a positive integer",
    });
  }
  validateCouponDates(data, ctx);
});

const ValidatedUpdateCouponSchema = UpdateCouponSchema.superRefine((data, ctx) => {
  if (data.discount_value !== undefined) {
    if (!Number.isFinite(data.discount_value) || data.discount_value <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["discount_value"],
        message: "Discount value must be greater than zero",
      });
    } else if (data.discount_type === "percentage" && data.discount_value > 100) {
      ctx.addIssue({
        code: "custom",
        path: ["discount_value"],
        message: "Percentage discount cannot exceed 100",
      });
    }
  }
  if (
    data.min_order_amount !== null &&
    data.min_order_amount !== undefined &&
    (!Number.isFinite(data.min_order_amount) || data.min_order_amount < 0)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["min_order_amount"],
      message: "Minimum order amount must be non-negative",
    });
  }
  if (
    data.max_uses !== null &&
    data.max_uses !== undefined &&
    (!Number.isInteger(data.max_uses) || data.max_uses <= 0)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["max_uses"],
      message: "Max uses must be a positive integer",
    });
  }
  if (
    data.max_uses_per_user !== null &&
    data.max_uses_per_user !== undefined &&
    (!Number.isInteger(data.max_uses_per_user) || data.max_uses_per_user <= 0)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["max_uses_per_user"],
      message: "Max uses per user must be a positive integer",
    });
  }
  validateCouponDates(data, ctx);
});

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
  if (body.expires_at !== undefined) {
    updates.expires_at = normalizeCouponExpiresAt(body.expires_at) ?? null;
  }
  return updates;
}

// Literal GET registered before any `/admin/coupons/:id` param route so `:id`
// never shadows the bare path (SEC-003: admin list now served via service role,
// not the dropped anon public-read policy).
router.get("/admin/coupons", requireTeam, guard("GET /admin/coupons"), async (req, res): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset, q } = parsed.data;
  const admin = req.admin!;
  let query = admin
    .from("coupons")
    .select("*", { count: "exact" });
  if (q) {
    const term = quotePostgrestValue(`%${escapeIlike(q)}%`);
    query = query.or(`code.ilike.${term},description.ilike.${term}`);
  }
  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json({ items: data ?? [], total: count ?? 0 });
  return;
});

router.post(
  "/admin/coupons",
  requireTeam,
  guard("POST /admin/coupons"),
  validate(ValidatedCreateCouponSchema),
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
        expires_at: normalizeCouponExpiresAt(body.expires_at) ?? null,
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
  requireTeam,
  guard("PATCH /admin/coupons/:id"),
  validate(ValidatedUpdateCouponSchema),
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

router.delete("/admin/coupons/:id", requireTeam, guard("DELETE /admin/coupons/:id"), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const rawId = normalizeId(req.params.id);

  // #652: keep the name; the row is gone once the delete succeeds.
  const label = await auditLabel(admin, "coupon", rawId);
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
    details: { label },
  });

  res.json({ success: true });
  return;
});

export default router;
