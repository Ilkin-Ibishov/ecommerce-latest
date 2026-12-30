import { createClient } from "@/lib/supabase/client";
import { getTranslatedField } from "@/lib/utils";
import { selectProductAvailability } from "./storefront-reads";

/** The read behind the storefront quick view (#392). */
function selectQuickViewProduct(supabase: ReturnType<typeof createClient>, slug: string) {
  return supabase
    .from("products")
    .select(
      "id, slug, price, original_price, stock, product_images(id, url, alt_text, sort_order), product_translations(id, lang_code, title, description)"
    )
    .eq("slug", slug)
    .eq("status", "active")
    .single();
}

interface QuickViewProduct {
  product_id: string;
  slug: string;
  title: string;
  price: number;
  original_price?: number | null;
  image: string | null;
  stock: number | null;
}

export async function fetchQuickViewProduct(
  slug: string,
  locale: string
): Promise<QuickViewProduct | null> {
  const supabase = createClient();
  const { data } = await selectQuickViewProduct(supabase, slug);

  if (!data) return null;

  const { data: availRows } = await selectProductAvailability(supabase, data.id);

  const hasUnlimited = (availRows ?? []).some((r: any) => r.available_quantity === null);
  const totalAvail = hasUnlimited
    ? null
    : (availRows ?? []).reduce((acc: number, r: any) => acc + Number(r.available_quantity), 0);
  const effectiveStock = hasUnlimited
    ? null
    : (availRows && availRows.length > 0 ? totalAvail : (data.stock ?? 0));

  const sortedImages = [...(data.product_images ?? [])].sort(
    (a: any, b: any) => a.sort_order - b.sort_order
  );

  const title = getTranslatedField(
    data.product_translations as any[],
    locale,
    "title",
    "Product"
  );

  return {
    product_id: data.id,
    slug: data.slug,
    title,
    price: data.price,
    original_price: data.original_price,
    image: sortedImages[0]?.url ?? null,
    stock: effectiveStock,
  };
}
