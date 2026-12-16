import { randomInt } from "node:crypto";
import { logger } from "./logger.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface BarcodeResult {
  title: string;
  images: string[];
}

export type ExternalBarcodeSource =
  | "openfoodfacts"
  | "openproductsfacts"
  | "openbeautyfacts"
  | "upcitemdb";

export interface ExternalBarcodeMatch {
  source: ExternalBarcodeSource;
  title: string;
  brand: string | null;
  images: string[];
}

// ---------------------------------------------------------------------------
// Barcode Validation & Generation
// ---------------------------------------------------------------------------

/**
 * Calculate the GS1 modulo-10 check digit for a numeric string.
 * Works for EAN-8, EAN-13, UPC-A (the last digit is the check digit).
 *
 * Algorithm:
 * 1. Starting from the rightmost digit (excluding check digit), alternate
 *    multipliers of 3 and 1 moving left.
 * 2. Sum all weighted digits.
 * 3. Check digit = (10 - (sum % 10)) % 10.
 */
function calculateCheckDigit(digits: string): number {
  const len = digits.length;
  let sum = 0;

  for (let i = 0; i < len - 1; i++) {
    const digit = Number(digits[i]);
    // For a barcode of length N, position from the right (excluding check digit)
    // determines the weight. The rightmost payload digit gets weight 3,
    // next gets 1, alternating.
    const posFromRight = len - 1 - i; // 1-based position from right
    const weight = posFromRight % 2 === 1 ? 3 : 1;
    sum += digit * weight;
  }

  return (10 - (sum % 10)) % 10;
}

/**
 * Validate that a string is a properly formatted barcode with a valid check digit.
 * Supports: EAN-8, EAN-13, UPC-A, UPC-E.
 */
export function validateBarcode(barcode: string): boolean {
  // Must be a non-empty string of digits only
  if (!barcode || !/^\d+$/.test(barcode)) {
    return false;
  }

  const len = barcode.length;

  switch (len) {
    case 8: {
      return validateEan8OrUpcE(barcode);
    }
    case 12: {
      return validateStandardCheckDigit(barcode);
    }
    case 13: {
      return validateStandardCheckDigit(barcode);
    }
    default:
      return false;
  }
}

function validateEan8OrUpcE(barcode: string): boolean {
  return validateStandardCheckDigit(barcode);
}

function validateStandardCheckDigit(barcode: string): boolean {
  const expectedCheckDigit = calculateCheckDigit(barcode);
  const actualCheckDigit = Number(barcode[barcode.length - 1]);
  return expectedCheckDigit === actualCheckDigit;
}

/**
 * Generate a valid GS1 in-store EAN-13 barcode (prefix 20-29).
 * Uses 2-digit prefix + 10 cryptographically random digits + 1 mod-10 check digit.
 */
export function generateInStoreEan13(prefix = "20"): string {
  const cleanPrefix = /^2\d$/.test(prefix) ? prefix : "20";
  let payload = cleanPrefix;
  for (let i = 0; i < 10; i++) {
    payload += String(randomInt(0, 10));
  }
  const checkDigit = calculateCheckDigit(`${payload}0`);
  return `${payload}${checkDigit}`;
}

/** Check whether a code is in the GS1 in-store EAN-13 range (prefixes 20-29). */
export function isInStoreEan13(barcode: string): boolean {
  return /^2\d{12}$/.test(barcode) && validateBarcode(barcode);
}

/** Infer variant_barcodes.source from a barcode value. */
export function detectBarcodeSource(barcode: string): "internal" | "manufacturer" {
  return isInStoreEan13(barcode.trim()) ? "internal" : "manufacturer";
}

// ---------------------------------------------------------------------------
// Barcode Lookup via Open Databases & UPCitemdb.com
// ---------------------------------------------------------------------------

const UPCITEMDB_API_URL = "https://api.upcitemdb.com/prod/trial/lookup";
const OPEN_FACTS_SOURCES: ReadonlyArray<{
  source: "openfoodfacts" | "openproductsfacts" | "openbeautyfacts";
  baseUrl: string;
}> = [
  { source: "openfoodfacts", baseUrl: "https://world.openfoodfacts.org" },
  { source: "openproductsfacts", baseUrl: "https://world.openproductsfacts.org" },
  { source: "openbeautyfacts", baseUrl: "https://world.openbeautyfacts.org" },
];
const EXTERNAL_TIMEOUT_MS = 3500;
const USER_AGENT = "SatioAdmin/1.0 (+https://satio.website)";

interface UpcItemDbResponse {
  code: string;
  total: number;
  offset: number;
  items?: UpcItemDbItem[];
}

interface UpcItemDbItem {
  ean: string;
  title?: string;
  description?: string;
  brand?: string;
  images?: string[];
}

interface OpenFactsResponse {
  status?: number;
  product?: {
    product_name?: string;
    product_name_az?: string;
    product_name_en?: string;
    product_name_ru?: string;
    brands?: string;
    image_front_url?: string;
    image_url?: string;
  };
}

async function fetchUpcItemDb(barcode: string): Promise<{ title: string; brand: string | null; images: string[] } | null> {
  try {
    const url = `${UPCITEMDB_API_URL}?upc=${encodeURIComponent(barcode)}`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "ecommerce-admin/1.0",
      },
      signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS),
    });

    if (!response.ok) {
      if (response.status === 429) {
        logger.warn({ barcode }, "UPCitemdb rate limit exceeded");
        throw new Error("Barcode lookup daily limit exceeded");
      }
      logger.warn({ barcode, status: response.status }, "UPCitemdb API returned non-OK status");
      return null;
    }

    const data = (await response.json()) as UpcItemDbResponse;
    if (!data.items || data.items.length === 0) return null;

    const item = data.items[0];
    const title = item.title?.trim() || "";
    const brand = item.brand?.trim() || null;
    const images: string[] = [];

    if (Array.isArray(item.images)) {
      for (const img of item.images) {
        if (typeof img === "string" && img.startsWith("https://")) {
          images.push(img);
        }
      }
    }

    if (!title && images.length === 0) return null;
    return { title, brand, images };
  } catch (error) {
    if (error instanceof Error && error.message.includes("daily limit")) {
      throw error;
    }
    logger.error({ barcode, error }, "Failed to look up barcode via UPCitemdb");
    return null;
  }
}

/**
 * Look up a barcode via the UPCitemdb.com free trial API.
 * Returns the product title and associated image URLs, or null if not found.
 */
export async function lookupBarcode(barcode: string): Promise<BarcodeResult | null> {
  if (!validateBarcode(barcode)) {
    return null;
  }
  const hit = await fetchUpcItemDb(barcode);
  return hit ? { title: hit.title, images: hit.images } : null;
}

async function fetchOpenFactsSource(
  source: "openfoodfacts" | "openproductsfacts" | "openbeautyfacts",
  baseUrl: string,
  barcode: string,
): Promise<ExternalBarcodeMatch | null> {
  try {
    const url = `${baseUrl}/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_az,product_name_en,product_name_ru,brands,image_front_url,image_url`;
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(EXTERNAL_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as OpenFactsResponse;
    if (data.status !== 1 || !data.product) return null;
    const p = data.product;
    const title = (p.product_name_az || p.product_name || p.product_name_en || p.product_name_ru || "").trim();
    const rawBrands = (p.brands || "").trim();
    const brand = rawBrands ? rawBrands.split(",")[0]!.trim() || null : null;
    const images = [p.image_front_url, p.image_url].filter(
      (u): u is string => typeof u === "string" && u.startsWith("https://"),
    );
    const dedupedImages = [...new Set(images)];
    if (!title && dedupedImages.length === 0) return null;
    return { source, title, brand, images: dedupedImages };
  } catch {
    return null;
  }
}

/**
 * Query open product databases for prefill suggestions (never blocks product creation).
 * Checks Open Food Facts / Open Products Facts / Open Beauty Facts first, then UPCitemdb.
 */
export async function lookupOpenDatabases(
  barcode: string,
  options?: {
    canUseUpcItemDb?: () => Promise<boolean>;
    onUpcItemDbUsed?: () => Promise<void>;
  },
): Promise<ExternalBarcodeMatch | null> {
  if (!validateBarcode(barcode)) {
    return null;
  }

  const openFactsResults = await Promise.all(
    OPEN_FACTS_SOURCES.map(({ source, baseUrl }) => fetchOpenFactsSource(source, baseUrl, barcode)),
  );
  const firstOpenFacts = openFactsResults.find((r): r is ExternalBarcodeMatch => r !== null);
  if (firstOpenFacts) {
    return firstOpenFacts;
  }

  if (options?.canUseUpcItemDb) {
    const allowed = await options.canUseUpcItemDb();
    if (!allowed) return null;
  }

  try {
    const upc = await fetchUpcItemDb(barcode);
    await options?.onUpcItemDbUsed?.();
    if (!upc) return null;
    return { source: "upcitemdb", title: upc.title, brand: upc.brand, images: upc.images };
  } catch {
    return null;
  }
}
