import { getTranslatedField } from "@/lib/utils";

export interface Banner {
  id: string;
  title: string;
  subtitle: string;
  image_url: string;
  cta_text: string;
  cta_url: string;
  sort_order: number;
  active: boolean;
}

export interface ProductTranslationRow {
  lang_code: string;
  title: string;
}

export interface BannerProductOption {
  id: string;
  slug: string;
  product_translations?: ProductTranslationRow[] | null;
}

/**
 * Extracts the product slug ONLY from an exact, locale-less product path (`/products/<slug>`).
 * Paths with explicit locale prefixes (`/az/products/...`) or query/hash params are treated as
 * custom URLs so those suffixes are never silently hidden or stripped.
 */
export function extractProductSlug(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^\/products\/([^/?#]+)$/);
  return match?.[1] ?? null;
}

export function resolveProductTitle(product: BannerProductOption, locale: string): string {
  const rows = (product.product_translations ?? []) as unknown as Record<string, unknown>[];
  const title = getTranslatedField(rows, locale, "title", product.slug);
  return title.trim() || product.slug;
}

export function isProductDestination(ctaUrl: string): boolean {
  return ctaUrl.trim() === "" || extractProductSlug(ctaUrl) !== null;
}
