import { storeIdOf } from "../lib/store-scope";
import { UpdateSiteSettingsBody } from "@workspace/api-zod";
import { Router, type IRouter } from "express";
import type { Database } from "@workspace/supabase-types";
import { storeDb } from "../lib/store-db";
import { requireAdmin } from "../middlewares/requireAdmin";
import { writeAudit } from "../lib/audit";
import { auditDiff } from "../lib/audit-diff";
import { auditRead } from "../lib/audit-label";
import { isAllowedSiteAssetSettingUrl } from "../lib/pwa-icon-fetch";
import { platformStatus } from "../middlewares/platformStatus";
import { reportRequestError } from "../lib/observability";
import { setPublicStorefrontCache } from "../lib/public-cache";
import {
  DEFAULT_SITE_SETTINGS,
  isValidHsl,
  validateColors,
  validateFonts,
} from "../lib/site-settings-validation";
import { registerSiteSettingsUploadRoutes } from "./site-settings-upload";
import { loadRecipientWrap, type RecipientWrap } from "../services/recipient-wrap";

export { isValidHsl, validateColors, validateFonts };

const router: IRouter = Router();

/** Recognized top-level fields in site_settings that may be updated via PATCH */
const VALID_FIELDS = [
  "store_name",
  "colors",
  "fonts",
  "logo_url",
  "favicon_url",
  "contact",
  "working_hours",
  "footer_text",
  "allow_negative_stock",
  "delivery_fee_azn",
  "free_delivery_threshold_azn",
  // Shop window theme; UpdateSiteSettingsBody allows only the known ids (docs/design-notes/storefront-themes.md).
  "storefront_theme",
] as const;

/**
 * GET /api/site-settings
 * Public endpoint — returns the full site_settings row or defaults.
 */
router.get("/site-settings", platformStatus("storefront_read"), async (req, res): Promise<void> => {
  const supabase = storeDb(req);

  const [{ data, error }, gift] = await Promise.all([
    supabase.from("site_settings").select("*").single(),
    giftModuleOf(supabase),
  ]);

  if (error || !data) {
    req.log.info("No site_settings row found, returning defaults");
    res.json({ ...DEFAULT_SITE_SETTINGS, gift });
    return;
  }

  setPublicStorefrontCache(res);
  res.json({ ...data, gift });
});

/**
 * #287: whether the checkout offers "send as a gift" and whether the recipient may pay at the door. Both are off
 * unless the owner set them in store_settings; a failed read keeps them off, and the database checks again anyway.
 * #913: `wrap` is the packaging choices while the module is on (services/recipient-wrap.ts), otherwise null.
 */
async function giftModuleOf(db: ReturnType<typeof storeDb>): Promise<{ enabled: boolean; recipient_can_pay: boolean; wrap: RecipientWrap | null }> {
  const { data } = await db
    .from("store_settings")
    .select("key, value")
    .in("key", ["recipient_orders_enabled", "recipient_pays_enabled"]);
  const on = (key: string) => (data ?? []).some((row: { key: string; value: string }) => row.key === key && row.value === "true");
  const enabled = on("recipient_orders_enabled");
  return { enabled, recipient_can_pay: on("recipient_pays_enabled"), wrap: enabled ? await loadRecipientWrap(db) : null };
}

/**
 * PATCH /api/site-settings
 * Admin-only endpoint — partial update with validation.
 * Ignores unrecognized fields, validates colors and fonts JSONB.
 * Returns 400 with field-level error details on validation failure.
 */
router.patch("/site-settings", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  // Types and lengths come from UpdateSiteSettingsBody; colours, fonts and the 2-decimal money rule are checked below.
  const parsed = UpdateSiteSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    const details: Record<string, string> = {};
    for (const issue of parsed.error.issues) details[issue.path.join(".") || "body"] ??= issue.message;
    res.status(400).json({ error: "Validation failed", details });
    return;
  }
  const body = parsed.data as Record<string, unknown>;

  // Filter to only recognized fields
  const updates: Record<string, unknown> = {};
  for (const field of VALID_FIELDS) {
    if (field in body) {
      updates[field] = body[field];
    }
  }

  // If no valid fields provided, return early with success (nothing to update)
  if (Object.keys(updates).length === 0) {
    const supabase = storeDb(req);
    const { data } = await supabase
      .from("site_settings")
      .select("*")
      .single();
    res.json(data);
    return;
  }

  // Validate colors if provided
  const allErrors: Record<string, string> = {};

  if ("colors" in updates) {
    const colorErrors = validateColors(updates.colors);
    if (colorErrors) {
      Object.assign(allErrors, colorErrors);
    }
  }

  // Validate fonts if provided
  if ("fonts" in updates) {
    const fontErrors = validateFonts(updates.fonts);
    if (fontErrors) {
      Object.assign(allErrors, fontErrors);
    }
  }

  // Validate allow_negative_stock if provided
  // #446, rules §3: negative stock is for the future offline till only. Refuse `true` until that ships; `false` stays allowed.
  if ("allow_negative_stock" in updates) {
    if (typeof updates.allow_negative_stock !== "boolean") {
      allErrors.allow_negative_stock = "allow_negative_stock must be a boolean";
    } else if (updates.allow_negative_stock === true) {
      allErrors.allow_negative_stock = "Negative stock is not available yet; it will be enabled with the offline till";
    }
  }

  // Validate delivery_fee_azn if provided (non-negative, at most 2 decimals, or null)
  if ("delivery_fee_azn" in updates) {
    const val = updates.delivery_fee_azn;
    if (val !== null) {
      if (typeof val !== "number" || isNaN(val) || val < 0 || !/^\d+(\.\d{1,2})?$/.test(String(val))) {
        allErrors.delivery_fee_azn = "delivery_fee_azn must be a non-negative number with at most 2 decimals, or null";
      }
    }
  }

  // Validate free_delivery_threshold_azn if provided (positive, at most 2 decimals, or null)
  if ("free_delivery_threshold_azn" in updates) {
    const val = updates.free_delivery_threshold_azn;
    if (val !== null) {
      if (typeof val !== "number" || isNaN(val) || val <= 0 || !/^\d+(\.\d{1,2})?$/.test(String(val))) {
        allErrors.free_delivery_threshold_azn = "free_delivery_threshold_azn must be a positive number with at most 2 decimals, or null";
      }
    }
  }

  // Validate logo_url and favicon_url if provided (null clears; non-null must belong to this store's storage)
  const storeId = storeIdOf(req);
  for (const field of ["logo_url", "favicon_url"] as const) {
    if (field in updates && updates[field] !== null && updates[field] !== undefined) {
      const val = updates[field];
      if (typeof val !== "string" || !isAllowedSiteAssetSettingUrl(val, storeId)) {
        allErrors[field] = `${field} must be a valid owned HTTPS storage URL or null`;
      }
    }
  }

  // Return 400 with field-level error details if validation failed
  if (Object.keys(allErrors).length > 0) {
    res.status(400).json({ error: "Validation failed", details: allErrors });
    return;
  }

  // Set updated_at explicitly in the same update
  updates.updated_at = new Date().toISOString();

  const supabase = storeDb(req);
  // #651: the settings as they were, so the log keeps only the changed fields with old → new.
  const before = await auditRead<Record<string, unknown>>(() => supabase.from("site_settings").select("*").maybeSingle());
  const { data, error } = await supabase
    .from("site_settings")
    .update(updates as Database["public"]["Tables"]["site_settings"]["Update"])
    .select("*")
    .single();

  if (error) {
    req.log.error({ error }, "Failed to update site_settings");
    reportRequestError(req, error, "Failed to update settings");
    res.status(500).json({ error: "Failed to update settings" });
    return;
  }

  req.log.info({ userId: ctx.user.id, fields: Object.keys(updates) }, "Site settings updated");

  // Audit log: only the fields whose value really changed, each as [old, new] (#651).
  const sent = { ...updates };
  delete sent.updated_at;
  const changes = auditDiff(before, sent);
  if (Object.keys(changes).length > 0) {
    writeAudit({ admin: ctx.admin, req, actorId: ctx.user.id, action: "update_settings", entityType: "site_settings", entityId: (data as { id?: string } | null)?.id ?? null, details: { changes } });
  }

  res.json(data);
});

registerSiteSettingsUploadRoutes(router);

export default router;
