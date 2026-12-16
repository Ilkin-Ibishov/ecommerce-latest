import type { AdminBarcodeLookupResponse } from "@workspace/api-client-react";
import type { PrintableLabelItem } from "@/components/admin/BarcodeLabelPrintDialog";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";

export function lookupAdminBarcode(code: string): Promise<AdminBarcodeLookupResponse> {
  return adminJson<AdminBarcodeLookupResponse>(
    apiUrl(`/admin/barcodes/lookup?code=${encodeURIComponent(code.trim())}`),
  );
}

export function generateStoreBarcode(): Promise<{ barcode: string; source: "internal" }> {
  return adminJson<{ barcode: string; source: "internal" }>(apiUrl("/admin/barcodes/generate"), {
    method: "POST",
  });
}

export function generateVariantBarcode(variantId: string): Promise<{ barcode: string; source: "internal" }> {
  return adminJson<{ barcode: string; source: "internal" }>(
    apiUrl(`/admin/variants/${variantId}/barcode/generate`),
    { method: "POST" },
  );
}

export async function fetchBarcodeLabels(productIds: string[]): Promise<PrintableLabelItem[]> {
  const res = await adminJson<{ items: PrintableLabelItem[] }>(apiUrl("/admin/barcodes/labels"), {
    method: "POST",
    body: JSON.stringify({ product_ids: productIds }),
  });
  return res.items;
}
