import { ReorderProductImagesBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../middlewares/requireTeam";
import { router, paramStr, productExists } from "./product-images-shared";
import { ownedStoragePath } from "../lib/storage-path";
import { storeIdOf } from "../lib/store-scope";
import { reportRequestError } from "../lib/observability";
import { zodErrorText } from "../lib/zod-error";

// ---------------------------------------------------------------------------
// 5.4 — Reorder and Delete Routes
// ---------------------------------------------------------------------------

/**
 * PATCH /api/admin/products/:id/images/reorder
 * Reorder images by providing image_ids in desired order.
 * Body: { image_ids: string[] }
 */
router.patch("/admin/products/:id/images/reorder", requireTeam, guard("PATCH /admin/products/:id/images/reorder"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const productId = paramStr(req.params.id);

  const exists = await productExists(ctx.admin, productId);
  if (!exists) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const parsed = ReorderProductImagesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }
  const { image_ids } = parsed.data;

  // Fetch all current images for the product
  const { data: currentImages, error: fetchError } = await ctx.admin
    .from("product_images")
    .select("id")
    .eq("product_id", productId);

  if (fetchError) {
    req.log.error({ error: fetchError, productId }, "Failed to fetch images for reorder");
    reportRequestError(req, fetchError, "Failed to fetch images for reorder");
    res.status(500).json({ error: "Failed to reorder images" });
    return;
  }

  const currentIds = new Set((currentImages ?? []).map((img) => img.id));
  const providedIds = new Set(image_ids);

  // Validate: provided IDs must match exactly the product's images
  if (providedIds.size !== currentIds.size) {
    res.status(400).json({ error: "Image IDs do not match product images" });
    return;
  }

  for (const id of image_ids) {
    if (!currentIds.has(id)) {
      res.status(400).json({ error: "Image IDs do not match product images" });
      return;
    }
  }

  // Update sort_order sequentially
  for (let i = 0; i < image_ids.length; i++) {
    const { error: updateError } = await ctx.admin
      .from("product_images")
      .update({ sort_order: i })
      .eq("id", image_ids[i])
      .eq("product_id", productId);

    if (updateError) {
      req.log.error({ error: updateError, imageId: image_ids[i] }, "Failed to update sort_order");
      reportRequestError(req, updateError, "Failed to update sort_order");
      res.status(500).json({ error: "Failed to reorder images" });
      return;
    }
  }

  // Return the updated images
  const { data: updatedImages } = await ctx.admin
    .from("product_images")
    .select("id, product_id, url, alt_text, sort_order, source")
    .eq("product_id", productId)
    .order("sort_order", { ascending: true });

  req.log.info({ productId, order: image_ids }, "Product images reordered");
  res.json({ images: updatedImages ?? [] });
});

/**
 * DELETE /api/admin/products/:id/images/:imageId
 * Delete a single product image. Reassigns sort_order to maintain contiguity.
 * If the image was uploaded (source='upload'), also deletes from Supabase Storage.
 */
router.delete("/admin/products/:id/images/:imageId", requireTeam, guard("DELETE /admin/products/:id/images/:imageId"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  const productId = paramStr(req.params.id);
  const imageId = paramStr(req.params.imageId);

  const exists = await productExists(ctx.admin, productId);
  if (!exists) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  // Fetch the image to verify it belongs to this product
  const { data: image, error: fetchError } = await ctx.admin
    .from("product_images")
    .select("id, url, source, sort_order")
    .eq("id", imageId)
    .eq("product_id", productId)
    .single();

  if (fetchError || !image) {
    res.status(404).json({ error: "Image not found" });
    return;
  }

  // Delete the record
  const { error: deleteError } = await ctx.admin
    .from("product_images")
    .delete()
    .eq("id", imageId);

  if (deleteError) {
    req.log.error({ error: deleteError, imageId, productId }, "Failed to delete product image");
    reportRequestError(req, deleteError, "Failed to delete product image");
    res.status(500).json({ error: "Failed to delete image" });
    return;
  }

  // If uploaded image, delete from storage (fire-and-forget)
  if (image.source === "upload") {
    const storagePath = ownedStoragePath(image.url, "site-assets", storeIdOf(req));
    if (storagePath) {
      const supabase = ctx.admin.raw;
      supabase.storage
        .from("site-assets")
        .remove([storagePath])
        .then(({ error: storageError }) => {
          if (storageError) {
            req.log.warn(
              { error: storageError, storagePath, imageId },
              "Failed to delete uploaded image from storage"
            );
          }
        })
        .catch((err: unknown) => {
          req.log.warn({ err, storagePath, imageId }, "Unexpected error deleting storage file");
        });
    }
  }

  // Reassign sort_order to maintain contiguity
  const { data: remainingImages, error: remainingError } = await ctx.admin
    .from("product_images")
    .select("id")
    .eq("product_id", productId)
    .order("sort_order", { ascending: true });

  if (remainingError) {
    req.log.error({ error: remainingError, productId, imageId }, "Failed to load remaining images for re-indexing");
    reportRequestError(req, remainingError, "Failed to load remaining images for re-indexing");
    res.status(500).json({ error: "Failed to re-index remaining images" });
    return;
  }

  if (remainingImages) {
    for (let i = 0; i < remainingImages.length; i++) {
      const { error: reindexError } = await ctx.admin
        .from("product_images")
        .update({ sort_order: i })
        .eq("id", remainingImages[i].id);
      if (reindexError) {
        req.log.error(
          { error: reindexError, productId, imageId: remainingImages[i].id },
          "Failed to re-index image sort_order"
        );
        reportRequestError(req, reindexError, "Failed to re-index image sort_order");
        res.status(500).json({ error: "Failed to re-index remaining images" });
        return;
      }
    }
  }

  req.log.info({ productId, imageId, source: image.source }, "Product image deleted");
  res.status(204).send();
});
