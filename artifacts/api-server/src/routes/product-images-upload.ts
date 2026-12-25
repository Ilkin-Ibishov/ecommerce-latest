import { storeIdOf } from "../lib/store-scope";
import { reportRequestError } from "../lib/observability";
import { requireTeam, guard } from "../middlewares/requireTeam";
import { validateAndUpload, AssetValidationError } from "../lib/asset-uploader";
import { deleteOwnedObjectByUrl } from "../lib/object-storage";
import { router, MAX_IMAGES_PER_PRODUCT, uploadProductImageMiddleware, paramStr, productExists, getImageCount, getNextSortOrder } from "./product-images-shared";

// ---------------------------------------------------------------------------
// 5.3 — Upload Route
// ---------------------------------------------------------------------------

/**
 * POST /api/admin/products/:id/images/upload
 * Upload an image file via multipart form data.
 * Uses the asset-uploader for validation and Supabase Storage upload.
 */
router.post(
  "/admin/products/:id/images/upload",
  requireTeam,
  guard("POST /admin/products/:id/images/upload"),
  uploadProductImageMiddleware,
  async (req, res): Promise<void> => {
    const ctx = { admin: req.admin!, user: req.user! };

    const productId = paramStr(req.params.id);

    const exists = await productExists(ctx.admin, productId);
    if (!exists) {
      res.status(404).json({ error: "Product not found" });
      return;
    }

    // Max images constraint (check before upload to avoid unnecessary upload)
    const currentCount = await getImageCount(ctx.admin, productId);
    if (currentCount >= MAX_IMAGES_PER_PRODUCT) {
      res.status(400).json({ error: "Maximum 5 images per product" });
      return;
    }

    const file = req.file as Express.Multer.File | undefined;
    if (!file) {
      res.status(400).json({ error: "No file provided. Use form field name 'file'." });
      return;
    }

    try {
      const result = await validateAndUpload({
        category: "product",
        file: file.buffer,
        originalName: file.originalname,
        storeId: storeIdOf(req),
      });

      // Store the returned CDN URL as a product_image
      const sortOrder = await getNextSortOrder(ctx.admin, productId);

      const { data: newImage, error } = await ctx.admin
        .from("product_images")
        .insert({
          product_id: productId,
          url: result.url,
          alt_text: null,
          sort_order: sortOrder,
          source: "upload",
        })
        .select("*")
        .single();

      if (error) {
        req.log.error({ error, productId }, "Failed to save uploaded image record");
        reportRequestError(req, error, "Failed to save uploaded image record");
        deleteOwnedObjectByUrl(result.url, storeIdOf(req)).catch((cleanupErr: unknown) => {
          req.log.warn({ err: cleanupErr, url: result.url }, "Failed to clean up orphaned upload");
        });
        res.status(500).json({ error: "Upload succeeded but failed to save image record" });
        return;
      }

      req.log.info({ productId, imageId: newImage.id, path: result.path }, "Product image uploaded");
      res.status(201).json(newImage);
    } catch (err: unknown) {
      if (err instanceof AssetValidationError) {
        // Map asset-uploader error codes to our expected responses
        if (err.statusCode === 413) {
          res.status(413).json({ error: "File exceeds 5 MB limit" });
          return;
        }
        if (err.statusCode === 415) {
          res.status(415).json({ error: "Unsupported image type" });
          return;
        }
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      req.log.error({ err, productId }, "Unexpected error uploading product image");
      reportRequestError(req, err, "Unexpected error uploading product image");
      res.status(500).json({ error: "Upload failed" });
    }
  }
);
