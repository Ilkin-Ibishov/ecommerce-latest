import { Router, type Request, type Response } from "express";
import { GetAdminBarcodeLabelsBody, LookupAdminBarcodeQueryParams } from "@workspace/api-zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { generateInStoreEan13, lookupOpenDatabases } from "../../lib/barcode-lookup";
import { checkDailyLimit, incrementDailyCount } from "../../lib/rate-limiter";
import { BARCODE_DAILY_LIMIT, BARCODE_SERVICE_KEY } from "../product-images-shared";
import { sendDbError, sendInternalError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { isDuplicateBarcodeError } from "./products-shared";

const router = Router();
const MAX_GENERATE_ATTEMPTS = 10;

async function generateUniqueStoreBarcode(admin: NonNullable<Request["admin"]>): Promise<string | null> {
  for (let i = 0; i < MAX_GENERATE_ATTEMPTS; i++) {
    const candidate = generateInStoreEan13("20");
    const { data, error } = await admin
      .from("variant_barcodes")
      .select("id")
      .eq("barcode", candidate)
      .limit(1);
    if (error) throw error;
    if (!data || data.length === 0) return candidate;
  }
  return null;
}

function pickTitle(translations: Array<{ lang_code?: string; title?: string }> | null | undefined, fallback: string): string {
  const list = translations ?? [];
  return list.find((t) => t.lang_code === "az")?.title?.trim()
    || list[0]?.title?.trim()
    || fallback;
}

router.get("/admin/barcodes/lookup", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const parsed = LookupAdminBarcodeQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "code is required" });
    return;
  }
  const code = parsed.data.code.trim();
  const admin = req.admin!;

  // 1. Check the shop's own catalog first.
  const { data: match, error } = await (admin as any)
    .from("variant_barcodes")
    .select(`
      barcode,
      variant_id,
      product_variants!inner (
        id, product_id, sku, price,
        products!inner (
          id,
          product_translations (lang_code, title),
          product_images (url, sort_order)
        )
      )
    `)
    .eq("barcode", code)
    .maybeSingle();

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  if (match?.product_variants?.products) {
    const pv = match.product_variants;
    const prod = pv.products;
    const images = [...(prod.product_images ?? [])].sort((a: { sort_order?: number }, b: { sort_order?: number }) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    res.json({
      status: "found_in_catalog",
      code,
      catalog: {
        product_id: prod.id,
        variant_id: pv.id,
        title: pickTitle(prod.product_translations, pv.sku ?? code),
        sku: pv.sku ?? null,
        barcode: match.barcode,
        price: Number(pv.price ?? 0),
        image_url: images[0]?.url ?? null,
      },
    });
    return;
  }

  // 2. Fall back to open databases as optional non-blocking suggestions.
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

router.post("/admin/barcodes/generate", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  try {
    const barcode = await generateUniqueStoreBarcode(admin);
    if (!barcode) {
      sendInternalError(req, res, { error: new Error("Exhausted barcode generation attempts") }, "Could not generate unique barcode");
      return;
    }
    res.json({ barcode, source: "internal" });
  } catch (err) {
    sendDbError(req, res, err);
  }
});

router.post("/admin/variants/:id/barcode/generate", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const variantId = param(req, "id");

  const { data: variant, error: vErr } = await admin
    .from("product_variants")
    .select("id, unit_of_measure")
    .eq("id", variantId)
    .maybeSingle();
  if (vErr) {
    sendDbError(req, res, vErr);
    return;
  }
  if (!variant) {
    res.status(404).json({ error: "Variant not found" });
    return;
  }

  const { data: existingPrimary, error: pErr } = await admin
    .from("variant_barcodes")
    .select("barcode")
    .eq("variant_id", variantId)
    .eq("is_primary", true)
    .maybeSingle();
  if (pErr) {
    sendDbError(req, res, pErr);
    return;
  }
  if (existingPrimary) {
    res.status(409).json({ error: "Variant already has a primary barcode", code: "variant_already_has_barcode" });
    return;
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    let barcode: string | null = null;
    try {
      barcode = await generateUniqueStoreBarcode(admin);
    } catch (err) {
      sendDbError(req, res, err);
      return;
    }
    if (!barcode) break;

    const { error: insErr } = await admin.from("variant_barcodes").insert({
      variant_id: variantId,
      barcode,
      source: "internal",
      is_primary: true,
      pack_quantity: 1,
      pack_unit: variant.unit_of_measure || "pcs",
    });
    if (!insErr) {
      await admin.from("product_variants").update({ barcode }).eq("id", variantId);
      res.json({ barcode, source: "internal" });
      return;
    }
    if (isDuplicateBarcodeError(insErr)) {
      continue;
    }
    sendDbError(req, res, insErr);
    return;
  }

  sendInternalError(req, res, { error: new Error("Failed to assign generated barcode"), variantId }, "Could not generate unique barcode");
});

router.post("/admin/barcodes/labels", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const parsed = GetAdminBarcodeLabelsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const admin = req.admin!;
  const { data: rows, error } = await (admin as any)
    .from("product_variants")
    .select(`
      id, product_id, sku, price, on_hand, sort_order,
      products!inner (id, product_translations (lang_code, title)),
      variant_barcodes (barcode, source, is_primary),
      variant_option_values (product_option_values (value))
    `)
    .in("product_id", parsed.data.product_ids)
    .order("sort_order", { ascending: true });

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const items = (rows ?? []).map((v: any) => {
    const primary = (v.variant_barcodes ?? []).find((b: any) => b.is_primary) ?? v.variant_barcodes?.[0] ?? null;
    const opts = (v.variant_option_values ?? [])
      .map((o: any) => o.product_option_values?.value)
      .filter((x: unknown): x is string => typeof x === "string" && x.length > 0);
    return {
      product_id: v.product_id,
      variant_id: v.id,
      title: pickTitle(v.products?.product_translations, v.sku ?? ""),
      variant_label: opts.length ? opts.join(" / ") : null,
      sku: v.sku ?? null,
      barcode: primary?.barcode ?? null,
      barcode_source: primary?.source ?? null,
      price: Number(v.price ?? 0),
      on_hand: Number(v.on_hand ?? 0),
    };
  });

  res.json({ items });
});

export default router;
