import type { Response } from "express";

/** Marks public read-only storefront GET responses as cacheable per store and origin. */
export function setPublicStorefrontCache(res: Response): void {
  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.vary("Origin");
  res.vary("X-Store-Id");
}
