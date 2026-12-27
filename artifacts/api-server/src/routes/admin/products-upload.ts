import { randomBytes } from "crypto";
import { productsRouter as router } from "./products-router";
import multer from "multer";
import { storeIdOf } from "../../lib/store-scope";
import { detectMimeType } from "../../lib/asset-uploader";
import { uploadObject } from "../../lib/object-storage";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const uploadSingleFile = upload.single("file");

router.post(
  "/admin/upload",
  requireTeam,
  guard("POST /admin/upload"),
  (req, res, next) => {
    uploadSingleFile(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof multer.MulterError) {
        const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
        res.status(status).json({ error: err.code === "LIMIT_FILE_SIZE" ? "File too large (max 10 MB)" : err.message });
        return;
      }
      next(err);
    });
  },
  async (req: any, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: "No file provided" });
    return;
  }

  // SEC-007: Validate by magic bytes, not client-provided extension
  const detected = detectMimeType(file.buffer);
  if (!detected) {
    res.status(415).json({ error: "File type not supported. Accepted: JPEG, PNG, WebP, AVIF" });
    return;
  }

  const storeId = storeIdOf(req);
  // New objects live under <store_id>/ (T2 storage policy)
  const fileName = `${storeId}/uploads/${Date.now()}-${randomBytes(8).toString("hex")}.${detected.ext}`;
  try {
    const url = await uploadObject({
      key: fileName,
      body: file.buffer,
      contentType: detected.mime,
      supabaseBucket: "product-images",
    });
    res.json({ url });
  } catch (err) {
    sendDbError(req, res, err, { logMessage: "Failed to upload file to storage" });
  }
});
