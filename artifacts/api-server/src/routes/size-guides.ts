import { Router, type IRouter } from "express";
import { storeDb } from "../lib/store-db";
import { isUuid, param } from "../lib/param";
import { sendDbError } from "../lib/db-error";
import { setPublicStorefrontCache } from "../lib/public-cache";

const router: IRouter = Router();

const SUPPORTED_LOCALES = ["az", "ru", "en"] as const;
type Locale = (typeof SUPPORTED_LOCALES)[number];

/** Localized header mappings keyed by locale */
const LOCALIZED_HEADERS: Record<Locale, Record<string, string>> = {
  az: { Size: "Ölçü", Chest: "Sinə", Waist: "Bel", Hips: "Omba", Length: "Uzunluq" },
  ru: { Size: "Размер", Chest: "Грудь", Waist: "Талия", Hips: "Бёдра", Length: "Длина" },
  en: {},
};

/**
 * Translate headers based on locale.
 * Falls back to the original header value if no translation is found.
 */
function localizeHeaders(headers: string[], locale: Locale): string[] {
  if (locale === "en") return headers;
  const map = LOCALIZED_HEADERS[locale];
  return headers.map((h) => map[h] ?? h);
}

/**
 * GET /api/size-guides/:categoryId
 * Public endpoint — returns size guide data for a given category,
 * or 200 null when the category has no size guide (so PDPs avoid 404s).
 * Accepts optional ?locale query parameter for localized headers.
 */
router.get("/size-guides/:categoryId", async (req, res): Promise<void> => {
  const categoryId = param(req, "categoryId");
  if (!isUuid(categoryId)) {
    res.status(400).json({ error: "Invalid category id" });
    return;
  }

  const localeParam = typeof req.query.locale === "string" ? req.query.locale : "az";
  const locale: Locale = SUPPORTED_LOCALES.includes(localeParam as Locale)
    ? (localeParam as Locale)
    : "az";

  const supabase = storeDb(req);
  const { data, error } = await supabase
    .from("size_guides")
    .select("category_id, headers, rows, measurement_unit, updated_at")
    .eq("category_id", categoryId)
    .maybeSingle();

  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to fetch size guide" });
    return;
  }

  setPublicStorefrontCache(res);

  if (!data) {
    res.json(null);
    return;
  }

  const headers = Array.isArray(data.headers) ? data.headers.map(String) : [];
  const rows = Array.isArray(data.rows)
    ? data.rows.map((row) => (Array.isArray(row) ? row.map(String) : []))
    : [];

  res.json({
    category_id: data.category_id,
    headers: localizeHeaders(headers, locale),
    rows,
    measurement_unit: data.measurement_unit,
    updated_at: data.updated_at,
  });
});

export default router;
