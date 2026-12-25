import type { CounterLookupItem } from "@workspace/api-client-react";
import type { ScanMatch } from "@/lib/barcode-scan";

/** What a receipt needs of a found product. The sale price is for recognising it; a purchase cost never comes along. */
export type EntryProduct = Pick<
  CounterLookupItem,
  "variant_id" | "sku" | "title" | "image" | "options" | "price" | "on_hand" | "pack_quantity"
>;

export const productFromScan = ({ variant, product }: ScanMatch): EntryProduct => ({
  variant_id: variant.id,
  sku: variant.sku ?? null,
  title: product.title,
  image: product.image_url ?? null,
  options: variant.options ?? [],
  price: variant.price,
  on_hand: variant.on_hand,
  pack_quantity: variant.pack_quantity ?? 1,
});

/** A line on its way to the receipt: a chosen product, or a scanned code that is still to be looked up. */
export interface LineEntry {
  key: number;
  /** Made once and sent again on a retry, so that a line saved before its answer was lost does not grow twice. */
  entryId: string;
  /** The product's title, or the code as it was scanned. */
  name: string;
  product: EntryProduct | null;
  quantity: number;
  unitCost: number | undefined;
  sortOrder: number;
}

/** The answer to a saved line. An older API sends no previous_quantity; the cost comes only with money.view. */
export interface SavedLine {
  id?: string;
  quantity?: number;
  unit_cost?: number | null;
  previous_quantity?: number | null;
}

/** An entry that joined a line already on the receipt. */
export interface GrownLine {
  name: string;
  from: number;
  to: number;
  unitCost: number | null;
}

export interface FailedEntry extends LineEntry {
  reason: "notFound" | "needsChoice" | "failed";
}
