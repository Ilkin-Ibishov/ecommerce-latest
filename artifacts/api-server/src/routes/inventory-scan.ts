import type { Request, Response } from "express";
import { router, requireTeam, guard } from "./inventory-shared";
import { sendDbError } from "../lib/db-error";
import { param } from "../lib/param";

// ─── 1. Barcode Scan Lookup (F2 Auth & F3 Multi-Variant List) ─
router.get("/inventory/scan/:barcode", requireTeam, guard("GET /inventory/scan/:barcode"), async (req: Request, res: Response) => {
  const admin = req.admin!;
  const barcode = param(req, "barcode");

  // Query variant_barcodes table (F3 / identification scenario matrix)
  const { data: barcodeRows, error } = await (admin as any)
    .from("variant_barcodes")
    .select(`
      barcode,
      pack_quantity,
      pack_unit,
      is_primary,
      source,
      product_variants!inner (
        id, sku, price, on_hand, unit_of_measure, track_stock, low_stock_threshold, is_default, archived_at, product_id,
        products (
          id, slug,
          product_translations (lang_code, title),
          product_images (url, sort_order, variant_id)
        ),
        variant_option_values (
          product_option_values (
            value,
            product_option_types (name)
          )
        )
      )
    `)
    .eq("barcode", barcode);

  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const activeRows = (barcodeRows ?? []).filter((r: any) => r.product_variants && !r.product_variants.archived_at);
  if (activeRows.length === 0) {
    return res.status(404).json({ error: "Barcode not found" });
  }

  const variantIds = barcodeRows.map((r: any) => r.product_variants?.id).filter(Boolean);
  const { data: availRows } = await (admin as any)
    .from("product_variant_availability")
    .select("variant_id, reserved_quantity, available_quantity, deficit_quantity")
    .in("variant_id", variantIds);

  const availMap = new Map<string, any>();
  for (const r of availRows ?? []) {
    availMap.set(r.variant_id, r);
  }

  const results = barcodeRows
    .filter((row: any) => row.product_variants && !row.product_variants.archived_at)
    .map((row: any) => {
      const variant = row.product_variants;
      const prod = variant.products;
      const title = prod?.product_translations?.find((t: any) => t.lang_code === "az")?.title
        ?? prod?.product_translations?.[0]?.title ?? "Product";
      const sortedImages = [...(prod?.product_images ?? [])].sort((a: any, b: any) => {
        const rank = (img: any) => (img.variant_id === variant.id ? 0 : img.variant_id == null ? 1 : 2);
        return rank(a) - rank(b) || a.sort_order - b.sort_order;
      });
      const imageUrl = sortedImages[0]?.url ?? null;

      const options = (variant.variant_option_values ?? []).map((vov: any) => ({
        name: vov?.product_option_values?.product_option_types?.name ?? "Option",
        value: vov?.product_option_values?.value ?? "",
      }));

      const avail = availMap.get(variant.id);
      const onHand = Number(variant.on_hand);
      const reserved = avail ? Number(avail.reserved_quantity) : 0;
      const available = avail
        ? (avail.available_quantity === null ? null : Number(avail.available_quantity))
        : (variant.track_stock === false ? null : Math.max(0, onHand - reserved));
      const deficit = avail ? Number(avail.deficit_quantity) : Math.max(0, reserved - onHand);

      return {
        variant: {
          id: variant.id,
          sku: variant.sku,
          barcode: row.barcode,
          pack_quantity: Number(row.pack_quantity ?? 1),
          pack_unit: row.pack_unit ?? variant.unit_of_measure,
          price: Number(variant.price),
          on_hand: onHand,
          reserved,
          available,
          deficit,
          unit_of_measure: variant.unit_of_measure,
          track_stock: variant.track_stock ?? true,
          low_stock_threshold: variant.low_stock_threshold != null ? Number(variant.low_stock_threshold) : null,
          options,
        },
        product: {
          id: prod?.id ?? variant.product_id,
          title,
          slug: prod?.slug ?? "",
          image_url: imageUrl,
        },
      };
    });

  if (results.length === 0) {
    return res.status(404).json({ error: "Barcode not found" });
  }

  return res.json(results);
});
