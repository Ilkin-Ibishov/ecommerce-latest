// S13 gift boxes: the shapes /admin/gift-boxes returns and the text for its refusals.
import { ApiError } from "@/lib/api-client";

export interface GiftBoxRow {
  id: string;
  name: string;
  variant_id: string;
  sku: string | null;
  price: number;
  on_hand: number;
  open_batches: number;
  avg_cost?: number | null; // owner only
}

export interface GiftBoxPart {
  line_no: number;
  variant_id: string;
  title: string;
  sku: string | null;
  quantity: number;
  returnable: boolean;
  price: number;
  track_stock: boolean;
  available: number | null;
  avg_cost?: number | null; // owner only
}

export interface GiftBoxBatch {
  id: string;
  batch_number: string;
  planned: number;
  confirmed: number;
  lost: number;
  ready_by: string | null;
  note: string | null;
  possible: number;
  held: Record<string, number>;
}

export interface GiftBoxDetail {
  id: string;
  name: string;
  price: number;
  sku: string | null;
  barcode: string | null;
  variant_id: string;
  on_hand: number;
  available: number | null;
  avg_cost?: number | null;
  parts: GiftBoxPart[];
  bought_separately: number;
  saving: number;
  max_boxes: number | null;
  batches: GiftBoxBatch[];
}

export interface DraftPart { variant_id: string; label: string; quantity: number; returnable: boolean }
export interface GiftBoxDraft { name: string; price: string; sku: string; barcode: string; parts: DraftPart[] }

export const emptyDraft: GiftBoxDraft = { name: "", price: "", sku: "", barcode: "", parts: [] };

export const draftFromDetail = (b: GiftBoxDetail): GiftBoxDraft => ({
  name: b.name,
  price: String(b.price),
  sku: b.sku ?? "",
  barcode: b.barcode ?? "",
  parts: b.parts.map((p) => ({
    variant_id: p.variant_id, label: p.sku ? `${p.title} (${p.sku})` : p.title, quantity: p.quantity, returnable: p.returnable,
  })),
});

// The request body POST/PUT /admin/gift-boxes takes (GiftBoxRequest in openapi.yaml).
export const draftBody = (d: GiftBoxDraft) => ({
  name: d.name.trim(),
  price: Number(d.price),
  sku: d.sku.trim() || null,
  barcode: d.barcode.trim() || null,
  parts: d.parts.map(({ variant_id, quantity, returnable }) => ({ variant_id, quantity, returnable })),
});

// What the save button needs before it turns on: a name, a price above 0 and 2 to 20 parts.
export const draftReady = (d: GiftBoxDraft): boolean => {
  const price = Number(d.price);
  return d.name.trim() !== "" && Number.isFinite(price) && price > 0 && d.parts.length >= 2 && d.parts.length <= 20;
};

export const money = (n: number | null | undefined) => (n == null ? "—" : Number(n).toFixed(2));

const KNOWN_ERRORS = new Set([
  "invalid_gift_box", "gift_box_parts_locked", "more_than_batch_holds", "batch_not_open", "more_than_free_boxes",
]);

// Turns a refusal into words: parts_short names how many boxes the parts make; known codes have their own text.
export function giftBoxError(e: unknown, t: (key: string) => string): string {
  if (e instanceof ApiError) {
    if (e.message === "parts_short") {
      const max = (e.body as { max_boxes?: number } | undefined)?.max_boxes ?? 0;
      return t("Admin.GiftBoxes.partsShort").replace("{n}", String(max));
    }
    if (KNOWN_ERRORS.has(e.message)) return t(`Admin.GiftBoxes.err_${e.message}`);
    return e.message;
  }
  return t("Admin.GiftBoxes.failed");
}
