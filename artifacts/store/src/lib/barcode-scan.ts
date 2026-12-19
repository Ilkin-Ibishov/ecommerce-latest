import type { BarcodeScanMatch, CounterLookupResult } from "@workspace/api-client-react";
import { AdminApiError, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";

/** `byName`: found by part of a name or SKU, so the person must confirm it even when it is the only one. */
export type ScanMatch = BarcodeScanMatch & { byName?: boolean };

/** `GET /inventory/scan/:barcode` answers a bare array (`BarcodeScanResult`), not `{ matches }`. */
export function toScanMatches(data: unknown): ScanMatch[] {
  return Array.isArray(data) ? (data as ScanMatch[]) : [];
}

/** Exact barcode first, else name or SKU (the till's lookup). Empty when nothing fits; throws on other errors. */
export async function scanBarcode(code: string): Promise<ScanMatch[]> {
  try {
    const matches = toScanMatches(await adminJson(apiUrl(`/inventory/scan/${encodeURIComponent(code)}`)));
    if (matches.length > 0) return matches;
  } catch (err) {
    if (!(err instanceof AdminApiError) || err.status !== 404) throw err;
  }
  const found = await adminJson<CounterLookupResult>(apiUrl(`/admin/counter/lookup?q=${encodeURIComponent(code)}`));
  return (found?.items ?? []).map((i) => ({
    byName: true,
    variant: {
      id: i.variant_id, sku: i.sku, pack_quantity: i.pack_quantity, price: i.price, on_hand: i.on_hand,
      unit_of_measure: "", options: i.options,
    },
    product: { id: i.product_id, title: i.title, slug: "", image_url: i.image },
  }));
}
