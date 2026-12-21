import { Router, type Request, type Response } from "express";
import { GetAdminBarcodeLabelsBody, LookupAdminBarcodeQueryParams } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { lookupOpenDatabases } from "../../lib/barcode-lookup";
import { checkDailyLimit, incrementDailyCount } from "../../lib/rate-limiter";
import { BARCODE_DAILY_LIMIT, BARCODE_SERVICE_KEY } from "../product-images-shared";
import { sendDbError, sendInternalError } from "../../lib/db-error";
import { param } from "../../lib/param";
import {
  assignInternalBarcodeToVariant,
  fetchBarcodeLabelItems,
  findCatalogProductByBarcode,
  generateUniqueStoreBarcode,
} from "../../services/barcode-admin";
import { zodErrorText } from "../../lib/zod-error";

const router = Router();

router.get("/admin/barcodes/lookup", requireTeam, guard("GET /admin/barcodes/lookup"), async (req: Request, res: Response): Promise<void> => {
  const parsed = LookupAdminBarcodeQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "code is required" });
    return;
  }
  const code = parsed.data.code.trim();
  const admin = req.admin!;

  try {
    const catalog = await findCatalogProductByBarcode(admin, code);
    if (catalog) {
      res.json({ status: "found_in_catalog", code, catalog });
      return;
    }
  } catch (err) {
    sendDbError(req, res, err);
    return;
  }

  const external = await lookupOpenDatabases(code, {
    canUseUpcItemDb: () => checkDailyLimit(BARCODE_SERVICE_KEY, BARCODE_DAILY_LIMIT),
    onUpcItemDbUsed: () => incrementDailyCount(BARCODE_SERVICE_KEY),
  });

  if (external) {
    res.json({ status: "external_match", code, external });
    return;
  }
  res.json({ status: "not_found", code });
});

router.post("/admin/barcodes/generate", requireTeam, guard("POST /admin/barcodes/generate"), async (req: Request, res: Response): Promise<void> => {
  try {
    const barcode = await generateUniqueStoreBarcode(req.admin!);
    if (!barcode) {
      sendInternalError(req, res, { error: new Error("Exhausted barcode generation attempts") }, "Could not generate unique barcode");
      return;
    }
    res.json({ barcode, source: "internal" });
  } catch (err) {
    sendDbError(req, res, err);
  }
});

router.post("/admin/variants/:id/barcode/generate", requireTeam, guard("POST /admin/variants/:id/barcode/generate"), async (req: Request, res: Response): Promise<void> => {
  const variantId = param(req, "id");
  try {
    const result = await assignInternalBarcodeToVariant(req.admin!, variantId);
    if (result.status === "not_found") {
      res.status(404).json({ error: "Variant not found" });
      return;
    }
    if (result.status === "already_exists") {
      res.status(409).json({ error: "Variant already has a primary barcode", code: "variant_already_has_barcode" });
      return;
    }
    if (result.status === "exhausted") {
      sendInternalError(req, res, { error: new Error("Failed to assign generated barcode"), variantId }, "Could not generate unique barcode");
      return;
    }
    res.json({ barcode: result.barcode, source: "internal" });
  } catch (err) {
    sendDbError(req, res, err);
  }
});

router.post("/admin/barcodes/labels", requireTeam, guard("POST /admin/barcodes/labels"), async (req: Request, res: Response): Promise<void> => {
  const parsed = GetAdminBarcodeLabelsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }
  try {
    const items = await fetchBarcodeLabelItems(req.admin!, parsed.data.product_ids);
    res.json({ items });
  } catch (err) {
    sendDbError(req, res, err);
  }
});

export default router;
