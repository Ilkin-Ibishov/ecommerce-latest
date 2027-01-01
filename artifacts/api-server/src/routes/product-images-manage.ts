import { ReorderProductImagesBody, UpdateProductImageBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../middlewares/requireTeam";
import { router, paramStr, productExists, validateImageVariantId } from "./product-images-shared";
import { sendDbError } from "../lib/db-error";
import { writeAudit } from "../lib/audit";
import { deleteOwnedObjectByUrl, resolveOwnedStorageUrl } from "../lib/object-storage";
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
    .select("id, product_id, variant_id, url, alt_text, sort_order, source")
    .eq("product_id", productId)
    .order("sort_order", { ascending: true });

  req.log.info({ productId, order: image_ids }, "Product images reordered");
  res.json({ images: updatedImages ?? [] });
});

/**
 * PATCH /api/admin/products/:id/images/:imageId
 * Assign or clear the variant link of an existing product image (#754 Phase 4).
 */
router.patch("/admin/products/:id/images/:imageId", requireTeam, guard("PATCH /admin/products/:id/images/:imageId"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const productId = paramStr(req.params.id);
  const imageId = paramStr(req.params.imageId);

  const exists = await productExists(ctx.admin, productId);
  if (!exists) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const parsed = UpdateProductImageBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }

  const variantCheck = await validateImageVariantId(ctx.admin, productId, parsed.data.variant_id);
  if (!variantCheck.ok) {
    res.status(variantCheck.status).json({ error: variantCheck.error });
    return;
  }

  const { data: updated, error } = await ctx.admin
    .from("product_images")
    .update({ variant_id: variantCheck.value })
    .eq("id", imageId)
    .eq("product_id", productId)
    .select("id, product_id, variant_id, url, alt_text, sort_order, source")
    .maybeSingle();

  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to update product image variant" });
    return;
  }
  if (!updated) {
    res.status(404).json({ error: "Image not found" });
    return;
  }

  writeAudit({
    admin: ctx.admin,
    req,
    actorId: ctx.user.id,
    action: "update_product_image",
    entityType: "product_image",
    entityId: imageId,
    details: { product_id: productId, variant_id: variantCheck.value },
  });
  res.json(updated);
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

  // If image lives in our own storage (R2 or Supabase) and no other product still references it,
  // delete it from storage (fire-and-forget). Checking ref count prevents breaking duplicated products.
  const storeId = storeIdOf(req);
  if (resolveOwnedStorageUrl(image.url, storeId)) {
    const { count: remainingRefs, error: refError } = await ctx.admin
      .from("product_images")
      .select("id", { count: "exact", head: true })
      .eq("url", image.url);
    if (!refError && (remainingRefs ?? 0) === 0) {
      deleteOwnedObjectByUrl(image.url, storeId).catch((err: unknown) => {
        req.log.warn({ err, imageId }, "Failed to delete uploaded image from storage");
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
