import { storeIdOf } from "../lib/store-scope";
import { UpdateSiteSettingsBody } from "@workspace/api-zod";
import {
  Router,
  type IRouter,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import multer from "multer";
import type { Database } from "@workspace/supabase-types";
import { storeDb } from "../lib/store-db";
import { requireAdmin } from "../middlewares/requireAdmin";
import { writeAudit } from "../lib/audit";
import { auditDiff } from "../lib/audit-diff";
import { auditRead } from "../lib/audit-label";
import { validateAndUpload, AssetValidationError, type AssetCategory } from "../lib/asset-uploader";
import { deleteOwnedObjectByUrl } from "../lib/object-storage";
import { isAllowedSiteAssetSettingUrl } from "../lib/pwa-icon-fetch";
import { platformStatus } from "../middlewares/platformStatus";
import { hslContrastRatio, MIN_CONTRAST_SAVE, parseHsl } from "@workspace/color-contrast";
import { reportRequestError } from "../lib/observability";

const router: IRouter = Router();

/** Valid keys for the colors JSONB field */
const COLOR_KEYS = ["primary", "secondary", "accent", "background", "text", "muted"] as const;

/** Valid keys for the fonts JSONB field */
const FONT_KEYS = ["heading", "body"] as const;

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
 * Validate an HSL color string in format "H S% L%"
 * H must be 0-360, S must be 0-100, L must be 0-100
 */
export function isValidHsl(value: unknown): boolean {
  return parseHsl(value) !== null;
}

/**
 * Validate the colors JSONB object.
 * Must contain exactly the keys: primary, secondary, accent, background, text, muted.
 * Each value must be a valid HSL string.
 * Returns an object with field-level error details or null if valid.
 */
export function validateColors(colors: unknown): Record<string, string> | null {
  if (typeof colors !== "object" || colors === null || Array.isArray(colors)) {
    return { colors: "Must be an object with keys: primary, secondary, accent, background, text, muted" };
  }

  const obj = colors as Record<string, unknown>;
  const objKeys = Object.keys(obj);
  const errors: Record<string, string> = {};

  // Check for exactly the required keys
  const requiredKeys = new Set<string>(COLOR_KEYS);
  const providedKeys = new Set(objKeys);

  for (const key of requiredKeys) {
    if (!providedKeys.has(key)) {
      errors[`colors.${key}`] = "Missing required color key";
    }
  }

  for (const key of providedKeys) {
    if (!requiredKeys.has(key)) {
      errors[`colors.${key}`] = "Unrecognized color key";
    }
  }

  if (Object.keys(errors).length > 0) {
    return errors;
  }

  // Validate each color value
  for (const key of COLOR_KEYS) {
    if (!isValidHsl(obj[key])) {
      errors[`colors.${key}`] = `Invalid HSL format. Expected "H S% L%" (e.g., "220 70% 50%")`;
    }
  }

  if (Object.keys(errors).length > 0) {
    return errors;
  }

  // Require >= 4.5:1 WCAG AA contrast between text and background
  const contrast = hslContrastRatio(obj.text, obj.background);
  if (contrast === null || contrast < MIN_CONTRAST_SAVE) {
    errors["colors.text"] = `Text and background contrast must be at least ${MIN_CONTRAST_SAVE}:1 (currently ${contrast !== null ? contrast.toFixed(2) : "0.00"}:1)`;
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * Validate the fonts JSONB object.
 * Must contain exactly the keys: heading, body.
 * Each value must be a non-empty string of at most 100 characters.
 * Returns an object with field-level error details or null if valid.
 */
export function validateFonts(fonts: unknown): Record<string, string> | null {
  if (typeof fonts !== "object" || fonts === null || Array.isArray(fonts)) {
    return { fonts: "Must be an object with keys: heading, body" };
  }

  const obj = fonts as Record<string, unknown>;
  const objKeys = Object.keys(obj);
  const errors: Record<string, string> = {};

  // Check for exactly the required keys
  const requiredKeys = new Set<string>(FONT_KEYS);
  const providedKeys = new Set(objKeys);

  for (const key of requiredKeys) {
    if (!providedKeys.has(key)) {
      errors[`fonts.${key}`] = "Missing required font key";
    }
  }

  for (const key of providedKeys) {
    if (!requiredKeys.has(key)) {
      errors[`fonts.${key}`] = "Unrecognized font key";
    }
  }

  if (Object.keys(errors).length > 0) {
    return errors;
  }

  // Validate each font value
  for (const key of FONT_KEYS) {
    const val = obj[key];
    if (typeof val !== "string" || val.length === 0) {
      errors[`fonts.${key}`] = "Must be a non-empty string";
    } else if (val.length > 100) {
      errors[`fonts.${key}`] = "Must be at most 100 characters";
    }
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

/** Default settings returned when no row exists in site_settings */
const DEFAULT_SETTINGS = {
  id: "00000000-0000-0000-0000-000000000001",
  store_name: { az: "", ru: "", en: "" },
  colors: {
    primary: "",
    secondary: "",
    accent: "",
    background: "",
    text: "",
    muted: "",
  },
  fonts: { heading: "", body: "" },
  logo_url: null,
  favicon_url: null,
  contact: { phone: "", email: "", address: "", social_links: {} },
  working_hours: { az: "", ru: "", en: "" },
  footer_text: { az: "", ru: "", en: "" },
  allow_negative_stock: false,
  delivery_fee_azn: null,
  free_delivery_threshold_azn: null,
  storefront_theme: "d",
  created_at: null,
  updated_at: null,
};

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

  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.vary("Origin");
  res.vary("X-Store-Id");

  if (error || !data) {
    req.log.info("No site_settings row found, returning defaults");
    res.json({ ...DEFAULT_SETTINGS, gift });
    return;
  }

  res.json({ ...data, gift });
});

/**
 * #287: whether the checkout offers "send as a gift" and whether the recipient may pay at the door. Both are off
 * unless the owner set them in store_settings; a failed read keeps them off, and the database checks again anyway.
 */
async function giftModuleOf(db: ReturnType<typeof storeDb>): Promise<{ enabled: boolean; recipient_can_pay: boolean }> {
  const { data } = await db
    .from("store_settings")
    .select("key, value")
    .in("key", ["recipient_orders_enabled", "recipient_pays_enabled"]);
  const on = (key: string) => (data ?? []).some((row: { key: string; value: string }) => row.key === key && row.value === "true");
  return { enabled: on("recipient_orders_enabled"), recipient_can_pay: on("recipient_pays_enabled") };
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

// ---------------------------------------------------------------------------
// File upload endpoints
// ---------------------------------------------------------------------------

/** Category upload size caps — match asset-uploader.ts limits so oversized bodies are rejected before full buffering */
const MAX_LOGO_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_FAVICON_UPLOAD_BYTES = 512 * 1024; // 512 KB

function createSingleFileUpload(maxBytes: number, maxLabel: string): RequestHandler {
  const uploader = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1 },
  }).single("file");

  return (req: Request, res: Response, next: NextFunction): void => {
    uploader(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          res.status(413).json({ error: `File exceeds the maximum allowed size of ${maxLabel}` });
          return;
        }
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    });
  };
}

const uploadLogo = createSingleFileUpload(MAX_LOGO_UPLOAD_BYTES, "2 MB");
const uploadFavicon = createSingleFileUpload(MAX_FAVICON_UPLOAD_BYTES, "512 KB");

/**
 * Shared upload handler for logo and favicon.
 * Validates and uploads the file, then updates the corresponding URL in site_settings.
 */
async function handleAssetUpload(
  req: Request,
  res: Response,
  category: AssetCategory,
  urlField: "logo_url" | "favicon_url"
): Promise<void> {
  const ctx = { admin: req.admin!, user: req.user! };

  const file = req.file as Express.Multer.File | undefined;
  if (!file) {
    res.status(400).json({ error: "No file provided. Use form field name 'file'." });
    return;
  }

  // Fetch current settings to get previousUrl for cleanup
  const supabase = storeDb(req);
  const { data: currentSettings } = await supabase
    .from("site_settings")
    .select(urlField)
    .single();

  const previousUrl =
    (currentSettings as { logo_url?: string | null; favicon_url?: string | null } | null)?.[
      urlField
    ] ?? null;

  try {
    const result = await validateAndUpload({
      category,
      file: file.buffer,
      originalName: file.originalname,
      previousUrl,
      storeId: storeIdOf(req),
    });

    // Update the corresponding URL field in site_settings
    const updatePayload: Record<string, unknown> = {
      [urlField]: result.url,
      updated_at: new Date().toISOString(),
    };

    const { error: updateError } = await supabase
      .from("site_settings")
      .update(updatePayload as Database["public"]["Tables"]["site_settings"]["Update"]);

    if (updateError) {
      req.log.error({ error: updateError }, `Failed to update ${urlField} in site_settings`);
      reportRequestError(req, updateError, `Failed to update ${urlField} in site_settings`);
      deleteOwnedObjectByUrl(result.url, storeIdOf(req)).catch((cleanupErr: unknown) => {
        req.log.warn({ err: cleanupErr, url: result.url }, "Failed to clean up orphaned site asset upload");
      });
      res.status(500).json({ error: `Upload succeeded but failed to update settings` });
      return;
    }

    req.log.info({ userId: ctx.user.id, category, url: result.url }, `${category} uploaded`);
    res.json({ url: result.url, path: result.path });
  } catch (err: unknown) {
    if (err instanceof AssetValidationError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    req.log.error({ err }, `Unexpected error uploading ${category}`);
    reportRequestError(req, err, `Unexpected error uploading ${category}`);
    res.status(500).json({ error: "Upload failed due to an internal error" });
  }
}

/**
 * POST /api/site-settings/upload/logo
 * Admin-only — upload a logo image.
 */
router.post("/site-settings/upload/logo", requireAdmin, uploadLogo, async (req, res): Promise<void> => {
  await handleAssetUpload(req, res, "logo", "logo_url");
});

/**
 * POST /api/site-settings/upload/favicon
 * Admin-only — upload a favicon image.
 */
router.post("/site-settings/upload/favicon", requireAdmin, uploadFavicon, async (req, res): Promise<void> => {
  await handleAssetUpload(req, res, "favicon", "favicon_url");
});

export default router;
