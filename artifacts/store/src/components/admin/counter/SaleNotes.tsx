import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { getTranslatedField } from "@/lib/utils";
import { formatPercent } from "./line-discount";

/** A line the database flagged when the sale was rung up, or one with its own discount. The API sends these to the owner only. */
export interface NotedLine {
  line_no: number;
  list_unit_price: number;
  charged_unit_price: number;
  discount_type?: string | null;
  discount_value?: number | null;
  line_discount?: number;
  price_mismatch: boolean;
  reservation_override: boolean;
  posted_after_count: boolean;
  product_variants: {
    sku: string | null;
    products: { product_translations: { lang_code: string; title: string }[] } | null;
  } | null;
}

export interface NotedSale {
  status: string;
  total_mismatch?: boolean;
  counter_sale_lines?: NotedLine[];
}

/**
 * What was unusual about a sale, in plain words under its status. A reminder, not a task: it needs no action and
 * shows on the owner's own sales too (Ilkin 2026-12-18).
 */
export function SaleNotes({ sale }: { sale: NotedSale }) {
  const { t, locale } = useI18n();
  const notes: string[] = [];
  if (sale.total_mismatch) notes.push(t("Admin.Counter.amountMismatch"));
  const lines = [...(sale.counter_sale_lines ?? [])].sort((a, b) => a.line_no - b.line_no);
  const titleOf = (l: NotedLine) => getTranslatedField(
    l.product_variants?.products?.product_translations, locale, "title",
    l.product_variants?.sku ?? t("Admin.Counter.productFallback"),
  );
  const titles = lines.map(titleOf);
  for (const [i, l] of lines.entries()) {
    // Two variants of one product share a title; the SKU tells them apart.
    const repeated = titles.indexOf(titles[i]) !== titles.lastIndexOf(titles[i]);
    const title = repeated && l.product_variants?.sku ? `${titles[i]}, ${l.product_variants.sku}` : titles[i];
    // A function keeps "$" in a product title literal.
    const add = (text: string) => notes.push(text.replace("{product}", () => title));
    if (l.price_mismatch) {
      add(t("Admin.Counter.flagPriceMismatch")
        .replace("{list}", formatAzn(l.list_unit_price)).replace("{charged}", formatAzn(l.charged_unit_price)));
    }
    if (Number(l.line_discount ?? 0) > 0) {
      add(t(l.discount_type === "percent" ? "Admin.Counter.noteLineDiscountPercent" : "Admin.Counter.noteLineDiscountAmount")
        .replace("{percent}", formatPercent(l.discount_value ?? 0)).replace("{amount}", formatAzn(l.line_discount)));
    }
    if (l.reservation_override) {
      add(t(sale.status === "posted" ? "Admin.Counter.flagReservationOverride" : "Admin.Counter.flagReservationPending"));
    }
    if (l.posted_after_count) add(t("Admin.Counter.flagPostedAfterCount"));
  }
  if (notes.length === 0) return null;
  return (
    <ul className="basis-full space-y-0.5 text-xs text-muted-foreground">
      {notes.map((note, i) => <li key={i}>{note}</li>)}
    </ul>
  );
}
