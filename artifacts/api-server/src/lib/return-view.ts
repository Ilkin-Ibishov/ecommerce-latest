import type { Request } from "express";
import { orderNumbersById } from "./order-number";
import { variantTitle } from "./variant-title";

// S11 returns: what a return's answer adds to the database function's row (#715 order number, #779 line titles).
/** #715: an order return names the order by its running number; the database function answers with its id only. */
export async function withOrderNumber(req: Request, ret: Record<string, unknown> | null): Promise<Record<string, unknown> | null> {
  if (!ret || typeof ret.order_id !== "string") return ret;
  const numbers = await orderNumbersById(req.admin!, [ret.order_id]);
  return { ...ret, order_number: numbers.get(ret.order_id) ?? null };
}

/** #779: attach product and variant option titles so lines without SKU never render as "—". */
export async function withLineTitles(req: Request, ret: Record<string, unknown> | null): Promise<Record<string, unknown> | null> {
  if (!ret || !Array.isArray(ret.lines) || ret.lines.length === 0) return ret;
  const lines = ret.lines as Array<Record<string, unknown>>;
  const variantIds = [...new Set(lines.map((l) => l.variant_id).filter((id): id is string => typeof id === "string"))];
  if (variantIds.length === 0) return ret;

  const { data: variants } = await req.admin!
    .from("product_variants")
    .select("id, products(product_translations(lang_code, title)), variant_option_values(product_option_values(value, product_option_types(name, sort_order)))")
    .in("id", variantIds);

  if (!variants || variants.length === 0) return ret;
  const byVariant = new Map<string, { product_title: string | null; variant_title: string | null }>();
  for (const v of variants) {
    const translations = (v.products as { product_translations?: Array<{ lang_code?: string; title?: string }> } | null)?.product_translations ?? [];
    const productTitle = translations.find((tr) => tr.lang_code === "az")?.title ?? translations[0]?.title ?? null;
    const optionTitle = variantTitle(v.variant_option_values, productTitle ?? "");
    const variantLabel = optionTitle && optionTitle !== productTitle ? optionTitle : null;
    byVariant.set(v.id, { product_title: productTitle, variant_title: variantLabel });
  }

  return {
    ...ret,
    lines: lines.map((l) => {
      const info = typeof l.variant_id === "string" ? byVariant.get(l.variant_id) : undefined;
      return info ? { ...l, ...info } : l;
    }),
  };
}
