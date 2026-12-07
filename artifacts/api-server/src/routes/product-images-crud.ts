import { requireAdmin } from "../middlewares/requireAdmin";
import { router, MAX_IMAGES_PER_PRODUCT, paramStr, productExists, getImageCount, getNextSortOrder } from "./product-images-shared";

// ---------------------------------------------------------------------------
// 5.1 — Core CRUD Routes
// ---------------------------------------------------------------------------

/**
 * GET /api/admin/products/:id/images
 * List all images for a product, sorted by sort_order ascending.
 */
router.get("/admin/products/:id/images", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const productId = paramStr(req.params.id);

  const exists = await productExists(ctx.admin, productId);
  if (!exists) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const { data, error } = await ctx.admin
    .from("product_images")
    .select("id, product_id, url, alt_text, sort_order, source, created_at")
    .eq("product_id", productId)
    .order("sort_order", { ascending: true });

  if (error) {
    req.log.error({ error, productId }, "Failed to fetch product images");
    res.status(500).json({ error: "Failed to fetch images" });
    return;
  }

  res.json({ images: data ?? [] });
});

/**
 * POST /api/admin/products/:id/images
 * Add an image from a URL (paste, search selection, or barcode selection).
 * Body: { url: string, alt_text?: string, source: string }
 */
router.post("/admin/products/:id/images", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const productId = paramStr(req.params.id);

  const exists = await productExists(ctx.admin, productId);
  if (!exists) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const { url, alt_text, source } = req.body;

  // Validate URL
  if (typeof url !== "string" || url.trim().length === 0) {
    res.status(400).json({ error: "URL is required" });
    return;
  }

  // Reject data URIs and blob URLs
  if (url.startsWith("data:") || url.startsWith("blob:")) {
    res.status(400).json({ error: "Data URIs and blob URLs are not supported" });
    return;
  }

  // HTTPS-only
  if (!url.startsWith("https://")) {
    res.status(400).json({ error: "Only HTTPS image URLs are accepted" });
    return;
  }

  // Validate source
  const validSources = ["search", "barcode", "paste", "upload"];
  const resolvedSource = validSources.includes(source) ? source : "paste";

  // Max images constraint
  const currentCount = await getImageCount(ctx.admin, productId);
  if (currentCount >= MAX_IMAGES_PER_PRODUCT) {
    res.status(400).json({ error: "Maximum 5 images per product" });
    return;
  }

  // Check for duplicate URL
  const { data: duplicate } = await ctx.admin
    .from("product_images")
    .select("id")
    .eq("product_id", productId)
    .eq("url", url)
    .single();

  if (duplicate) {
    res.status(409).json({ error: "This image is already added to the product" });
    return;
  }

  const sortOrder = await getNextSortOrder(ctx.admin, productId);

  const { data: newImage, error } = await ctx.admin
    .from("product_images")
    .insert({
      product_id: productId,
      url,
      alt_text: alt_text ?? null,
      sort_order: sortOrder,
      source: resolvedSource,
    })
    .select("*")
    .single();

  if (error) {
    // Handle unique constraint violation at DB level (race condition)
    if (error.code === "23505") {
      res.status(409).json({ error: "This image is already added to the product" });
      return;
    }
    req.log.error({ error, productId, url }, "Failed to add product image");
    res.status(500).json({ error: "Failed to add image" });
    return;
  }

  req.log.info({ productId, imageId: newImage.id, source: resolvedSource }, "Product image added");
  res.status(201).json(newImage);
});
