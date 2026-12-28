import { AddProductImageBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../middlewares/requireTeam";
import { reportRequestError } from "../lib/observability";
import { router, MAX_IMAGES_PER_PRODUCT, paramStr, productExists, getImageCount, getNextSortOrder, validateImageVariantId } from "./product-images-shared";
import { zodErrorText } from "../lib/zod-error";

// ---------------------------------------------------------------------------
// 5.1 — Core CRUD Routes
// ---------------------------------------------------------------------------

/**
 * GET /api/admin/products/:id/images
 * List all images for a product, sorted by sort_order ascending.
 */
router.get("/admin/products/:id/images", requireTeam, guard("GET /admin/products/:id/images"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const productId = paramStr(req.params.id);

  const exists = await productExists(ctx.admin, productId);
  if (!exists) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const { data, error } = await ctx.admin
    .from("product_images")
    .select("id, product_id, variant_id, url, alt_text, sort_order, source")
    .eq("product_id", productId)
    .order("sort_order", { ascending: true });

  if (error) {
    req.log.error({ error, productId }, "Failed to fetch product images");
    reportRequestError(req, error, "Failed to fetch product images");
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
router.post("/admin/products/:id/images", requireTeam, guard("POST /admin/products/:id/images"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const productId = paramStr(req.params.id);

  const exists = await productExists(ctx.admin, productId);
  if (!exists) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  // AddProductImageBody allows only https:// URLs (so no data: or blob: URIs) and the four known sources.
  const parsed = AddProductImageBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }
  const { url, alt_text, source, variant_id } = parsed.data;
  const resolvedSource = source ?? "paste";

  const variantCheck = await validateImageVariantId(ctx.admin, productId, variant_id);
  if (!variantCheck.ok) {
    res.status(variantCheck.status).json({ error: variantCheck.error });
    return;
  }

  // Max images constraint
  const currentCount = await getImageCount(ctx.admin, productId);
  if (currentCount >= MAX_IMAGES_PER_PRODUCT) {
    res.status(400).json({ error: `Maximum ${MAX_IMAGES_PER_PRODUCT} images per product` });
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
      variant_id: variantCheck.value,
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
    reportRequestError(req, error, "Failed to add product image");
    res.status(500).json({ error: "Failed to add image" });
    return;
  }

  req.log.info({ productId, imageId: newImage.id, source: resolvedSource }, "Product image added");
  res.status(201).json(newImage);
});
