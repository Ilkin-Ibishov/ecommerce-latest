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
import { storeIdOf } from "../lib/store-scope";
import { storeDb } from "../lib/store-db";
import { requireAdmin } from "../middlewares/requireAdmin";
import { validateAndUpload, AssetValidationError, type AssetCategory } from "../lib/asset-uploader";
import { deleteOwnedObjectByUrl } from "../lib/object-storage";
import { reportRequestError } from "../lib/observability";

const router: IRouter = Router();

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
  urlField: "logo_url" | "favicon_url",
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
    (currentSettings as { logo_url?: string | null; favicon_url?: string | null } | null)?.[urlField] ?? null;

  try {
    const result = await validateAndUpload({
      category,
      file: file.buffer,
      originalName: file.originalname,
      previousUrl,
      storeId: storeIdOf(req),
    });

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
      res.status(500).json({ error: "Upload succeeded but failed to update settings" });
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

router.post("/site-settings/upload/logo", requireAdmin, uploadLogo, async (req, res): Promise<void> => {
  await handleAssetUpload(req, res, "logo", "logo_url");
});

router.post("/site-settings/upload/favicon", requireAdmin, uploadFavicon, async (req, res): Promise<void> => {
  await handleAssetUpload(req, res, "favicon", "favicon_url");
});

export default router;
