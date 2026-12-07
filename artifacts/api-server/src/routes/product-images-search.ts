import { requireAdmin } from "../middlewares/requireAdmin";
import { searchImages, isSearchCooldownActive } from "../lib/image-search";
import { validateBarcode, lookupBarcode } from "../lib/barcode-lookup";
import { checkDailyLimit, incrementDailyCount } from "../lib/rate-limiter";
import { router, BARCODE_DAILY_LIMIT, BARCODE_SERVICE_KEY, paramStr, productExists } from "./product-images-shared";

// ---------------------------------------------------------------------------
// 5.2 — Search and Barcode Routes
// ---------------------------------------------------------------------------

/**
 * POST /api/admin/products/:id/images/search
 * Search for candidate images via Google Images scraping.
 * Body: { query: string }
 */
router.post("/admin/products/:id/images/search", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const productId = paramStr(req.params.id);

  const exists = await productExists(ctx.admin, productId);
  if (!exists) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const { query } = req.body;

  // Validate query
  if (typeof query !== "string" || query.trim().length < 2) {
    res.status(400).json({ error: "Search query must be at least 2 characters" });
    return;
  }

  if (query.length > 200) {
    res.status(400).json({ error: "Search query is too long" });
    return;
  }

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
router.post("/admin/products/:id/images/barcode", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const productId = paramStr(req.params.id);

  const exists = await productExists(ctx.admin, productId);
  if (!exists) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const { barcode } = req.body;

  // Validate barcode format
  if (typeof barcode !== "string" || !validateBarcode(barcode)) {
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
