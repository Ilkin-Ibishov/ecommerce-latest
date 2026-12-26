import type { Response } from "express";

/** Marks public read-only storefront GET responses as private browser-cacheable per store/host/origin. */
export function setPublicStorefrontCache(res: Response): void {
  res.set("Cache-Control", "private, max-age=60");
  res.vary("Origin");
  res.vary("X-Store-Host");
  res.vary("X-Store-Id");
}
