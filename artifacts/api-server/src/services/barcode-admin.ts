import type { Request } from "express";
import { generateInStoreEan13 } from "../lib/barcode-lookup";
import { isDuplicateBarcodeError } from "../routes/admin/products-shared";

type AdminClient = NonNullable<Request["admin"]>;
const MAX_GENERATE_ATTEMPTS = 10;

function pickTitle(
  translations: Array<{ lang_code?: string; title?: string }> | null | undefined,
  fallback: string,
): string {
  const list = translations ?? [];
  return list.find((t) => t.lang_code === "az")?.title?.trim()
    || list[0]?.title?.trim()
    || fallback;
}

export async function generateUniqueStoreBarcode(admin: AdminClient): Promise<string | null> {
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

export async function findCatalogProductByBarcode(admin: AdminClient, code: string) {
  const { data: match, error } = await (admin as any)
    .from("variant_barcodes")
    .select(`
      barcode,
      variant_id,
      product_variants!inner (
        id, product_id, sku, price,
        products!inner (
          id, kind,
          product_translations (lang_code, title),
          product_images (url, sort_order)
        )
      )
    `)
    .eq("barcode", code)
    .maybeSingle();

  if (error) throw error;
  if (!match?.product_variants?.products) return null;

  const pv = match.product_variants;
  const prod = pv.products;
  const images = [...(prod.product_images ?? [])].sort(
    (a: { sort_order?: number }, b: { sort_order?: number }) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
  );
  return {
    product_id: prod.id as string,
    kind: (prod.kind ?? null) as string | null,
    variant_id: pv.id as string,
    title: pickTitle(prod.product_translations, pv.sku ?? code),
    sku: (pv.sku ?? null) as string | null,
    barcode: match.barcode as string,
    price: Number(pv.price ?? 0),
    image_url: (images[0]?.url ?? null) as string | null,
  };
}

export async function assignInternalBarcodeToVariant(
  admin: AdminClient,
  variantId: string,
): Promise<{ status: "ok"; barcode: string } | { status: "not_found" } | { status: "already_exists" } | { status: "exhausted" }> {
  const { data: variant, error: vErr } = await admin
    .from("product_variants")
    .select("id, unit_of_measure")
    .eq("id", variantId)
    .maybeSingle();
  if (vErr) throw vErr;
  if (!variant) return { status: "not_found" };

  const { data: existingPrimary, error: pErr } = await admin
    .from("variant_barcodes")
    .select("barcode")
    .eq("variant_id", variantId)
    .eq("is_primary", true)
    .maybeSingle();
  if (pErr) throw pErr;
  if (existingPrimary) return { status: "already_exists" };

  for (let attempt = 0; attempt < 3; attempt++) {
    const barcode = await generateUniqueStoreBarcode(admin);
    if (!barcode) break;

    const { error: insErr } = await admin.from("variant_barcodes").insert({
      variant_id: variantId,
      barcode,
      source: "internal",
      is_primary: true,
      pack_quantity: 1,
      pack_unit: variant.unit_of_measure || "pcs",
    });
    // product_variants.barcode follows through trg_variant_barcodes_sync_mirror (#785).
    if (!insErr) {
      return { status: "ok", barcode };
    }
    if (isDuplicateBarcodeError(insErr)) continue;
    throw insErr;
  }
  return { status: "exhausted" };
}

export async function fetchBarcodeLabelItems(admin: AdminClient, productIds: string[]) {
  const { data: rows, error } = await (admin as any)
    .from("product_variants")
    .select(`
      id, product_id, sku, price, on_hand, sort_order,
      products!inner (id, product_translations (lang_code, title)),
      variant_barcodes (barcode, source, is_primary),
      variant_option_values (product_option_values (value))
    `)
    .in("product_id", productIds)
    .order("sort_order", { ascending: true });

  if (error) throw error;

  return (rows ?? []).map((v: any) => {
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
}
