import type { Translate } from "./types";

export async function readVariantError(res: Response, duplicateBarcodeMsg: string, duplicateComboMsg: string, fallback: string): Promise<string> {
  const json = await res.json().catch(() => ({}));
  if (res.status === 409 && json.code === "variant_barcodes_store_barcode_key") return duplicateBarcodeMsg;
  if (res.status === 409 && json.code === "variant_option_combo_exists") return duplicateComboMsg;
  return json.error || fallback;
}

export function selectedOptionIds(optionValues: Record<string, string>): string[] {
  return Object.values(optionValues).filter(Boolean);
}

export function validatePrice(t: Translate, raw: string, trackStock: boolean): { ok: true; value: number } | { ok: false; message: string } {
  const num = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(num) || num < 0) {
    return { ok: false, message: trackStock ? t("Admin.Variants.pricePositiveRequired") : t("Admin.Variants.priceNonNegativeRequired") };
  }
  if (trackStock && num <= 0) return { ok: false, message: t("Admin.Variants.pricePositiveRequired") };
  return { ok: true, value: num };
}
