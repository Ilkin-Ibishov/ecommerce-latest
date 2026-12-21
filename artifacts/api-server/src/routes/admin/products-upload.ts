import { productsRouter as router } from "./products-router";
import multer from "multer";
import { storeIdOf } from "../../lib/store-scope";
import { detectMimeType } from "../../lib/asset-uploader";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const BUCKET = "product-images";

async function ensureBucket(admin: any) {
  const { data: buckets } = await admin.storage.listBuckets();
  if (!buckets?.find((b: any) => b.name === BUCKET)) {
    await admin.storage.createBucket(BUCKET, { public: true, fileSizeLimit: 10485760 });
  }
}

router.post("/admin/upload", requireTeam, guard("POST /admin/upload"), upload.single("file"), async (req: any, res) => {
  const ctx = { admin: req.admin!, user: req.user! };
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

  const ext = detected.ext;
  const storeId = storeIdOf(req);
  const admin = req.admin!.raw; // storage call, not a table query
  await ensureBucket(admin);
  // New objects live under <store_id>/ (T2 storage policy)
  const fileName = `${storeId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { error } = await admin.storage.from(BUCKET).upload(fileName, file.buffer, {
    contentType: detected.mime, upsert: false,
  });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const { data: { publicUrl } } = admin.storage.from(BUCKET).getPublicUrl(fileName);
  res.json({ url: publicUrl });
});

