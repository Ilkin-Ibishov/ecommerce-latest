import { LookupProductImagesByBarcodeBody, SearchProductImagesBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../middlewares/requireTeam";
import { searchImages, isSearchCooldownActive } from "../lib/image-search";
import { validateBarcode, lookupBarcode } from "../lib/barcode-lookup";
import { checkDailyLimit, incrementDailyCount } from "../lib/rate-limiter";
import { router, BARCODE_DAILY_LIMIT, BARCODE_SERVICE_KEY, paramStr, productExists } from "./product-images-shared";
import { zodErrorText } from "../lib/zod-error";

// ---------------------------------------------------------------------------
// 5.2 — Search and Barcode Routes
// ---------------------------------------------------------------------------

/**
 * POST /api/admin/products/:id/images/search
 * Search for candidate images via Google Images scraping.
 * Body: { query: string }
 */
router.post("/admin/products/:id/images/search", requireTeam, guard("POST /admin/products/:id/images/search"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const productId = paramStr(req.params.id);

  const exists = await productExists(ctx.admin, productId);
  if (!exists) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const parsed = SearchProductImagesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }
  const { query } = parsed.data;

  // Check cooldown
  if (isSearchCooldownActive()) {
    res.status(429).json({ error: "Please wait before searching again" });
    return;
  }

  try {
    const images = await searchImages(query.trim());
    res.json({ images });
  } catch (error) {
    req.log.error({ error, query, productId }, "Image search failed");
    res.status(502).json({ error: "Image search unavailable" });
  }
});

/**
 * POST /api/admin/products/:id/images/barcode
 * Look up product images via barcode (EAN/UPC).
 * Body: { barcode: string }
 */
router.post("/admin/products/:id/images/barcode", requireTeam, guard("POST /admin/products/:id/images/barcode"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const productId = paramStr(req.params.id);

  const exists = await productExists(ctx.admin, productId);
  if (!exists) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const parsed = LookupProductImagesByBarcodeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }
  const { barcode } = parsed.data;

  // The schema checks digits and length; validateBarcode also checks the EAN/UPC check digit.
  if (!validateBarcode(barcode)) {
    res.status(400).json({ error: "Invalid barcode format" });
    return;
  }

  // Check daily rate limit
  const allowed = await checkDailyLimit(BARCODE_SERVICE_KEY, BARCODE_DAILY_LIMIT);
  if (!allowed) {
    res.status(429).json({ error: "Barcode lookup daily limit exceeded" });
    return;
  }

  try {
    const result = await lookupBarcode(barcode);
    await incrementDailyCount(BARCODE_SERVICE_KEY);

    if (!result || result.images.length === 0) {
      res.json({ images: [] });
      return;
    }

    res.json({ images: result.images, title: result.title });
  } catch (error) {
    if (error instanceof Error && error.message.includes("daily limit")) {
      res.status(429).json({ error: "Barcode lookup daily limit exceeded" });
      return;
    }
    req.log.error({ error, barcode, productId }, "Barcode lookup failed");
    res.status(502).json({ error: "Barcode lookup unavailable" });
  }
});
