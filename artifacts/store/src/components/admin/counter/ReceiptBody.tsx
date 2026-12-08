import { formatDateTime } from "@/lib/format-date";

export interface ReceiptLine {
  line_no: number;
  quantity: number;
  charged_unit_price: number;
  net_line_total: number;
  product_variants: {
    sku: string | null;
    products: { product_translations: { lang_code: string; title: string }[] } | null;
  } | null;
}

export interface ReceiptSaleData {
  sale_number: number;
  sold_at: string;
  payment_method: string;
  status: string;
  bundle_discount: number;
  owner_discount: number;
  total_amount: number;
  cashier?: { full_name: string | null } | null;
  lines: ReceiptLine[];
}

export interface ReceiptLabels {
  defaultTitle: string;
  salePrefix: string;
  voidedSuffix: string;
  cashierLabel: string;
  productFallback: string;
  discountLabel: string;
  totalLabel: string;
  paymentMethodLabel: string;
  paymentMethods: Record<string, string>;
  tenderedLabel?: string;
  changeLabel?: string;
  thankYou: string;
  currencyCode: string;
  showLineCurrency?: boolean;
}

/** Gross line amount in AZN (exact qəpik arithmetic), matching quantity * charged_unit_price. */
export function grossLineTotal(quantity: number, chargedUnitPrice: number): number {
  return (Math.round(Number(chargedUnitPrice) * 100) * quantity) / 100;
}

function resolveLineTitle(line: ReceiptLine, locale: string, fallback: string): string {
  const translations = line.product_variants?.products?.product_translations ?? [];
  return (
    translations.find((x) => x.lang_code === locale)?.title ??
    translations[0]?.title ??
    line.product_variants?.sku ??
    fallback
  );
}

export function ReceiptBody({
  id,
  className,
  sale,
  shop,
  locale,
  tendered,
  change,
  labels,
}: {
  id: string;
  className?: string;
  sale: ReceiptSaleData;
  shop: { name: string; phone: string };
  locale: string;
  tendered?: number | null;
  change?: number | null;
  labels: ReceiptLabels;
}) {
  const discount = Number(sale.bundle_discount) + Number(sale.owner_discount);
  const lineSuffix = labels.showLineCurrency ? ` ${labels.currencyCode}` : "";
  const paymentDisplay = labels.paymentMethods[sale.payment_method] ?? sale.payment_method;

  return (
    <div id={id} className={className}>
      <p className="text-center text-sm font-bold">{shop.name || labels.defaultTitle}</p>
      {shop.phone && <p className="text-center text-[11px] text-muted-foreground print:text-black">{shop.phone}</p>}
      <p className="mt-2 font-semibold">
        {labels.salePrefix} #{sale.sale_number}
        {sale.status === "voided" && labels.voidedSuffix}
      </p>
      <p className="text-[11px] text-muted-foreground print:text-black">
        {formatDateTime(sale.sold_at)}
      </p>
      {sale.cashier?.full_name && (
        <p className="text-[11px]">
          {labels.cashierLabel} {sale.cashier.full_name.split(" ")[0]}
        </p>
      )}
      <hr className="my-2 border-dashed border-border print:border-black" />
      {sale.lines.map((l) => (
        <div key={l.line_no} className="mb-1.5">
          <p className="truncate font-sans font-medium">{resolveLineTitle(l, locale, labels.productFallback)}</p>
          <p className="flex justify-between tabular-nums">
            <span>{l.quantity} × {Number(l.charged_unit_price).toFixed(2)}</span>
            <span className="font-semibold">
              {grossLineTotal(l.quantity, l.charged_unit_price).toFixed(2)}
              {lineSuffix}
            </span>
          </p>
        </div>
      ))}
      <hr className="my-2 border-dashed border-border print:border-black" />
      {discount > 0 && (
        <p className="flex justify-between tabular-nums">
          <span>{labels.discountLabel}</span>
          <span>−{discount.toFixed(2)}{lineSuffix}</span>
        </p>
      )}
      <p className="flex justify-between text-sm font-bold tabular-nums">
        <span>{labels.totalLabel}</span>
        <span>{Number(sale.total_amount).toFixed(2)} {labels.currencyCode}</span>
      </p>
      <p className="mt-1">
        {labels.paymentMethodLabel} {paymentDisplay}
      </p>
      {sale.payment_method === "cash" && tendered != null && labels.tenderedLabel && (
        <div className="mt-1 space-y-0.5 border-t border-dotted border-border pt-1 tabular-nums print:border-black">
          <p className="flex justify-between">
            <span>{labels.tenderedLabel}</span>
            <span>{tendered.toFixed(2)} {labels.currencyCode}</span>
          </p>
          {change != null && labels.changeLabel && (
            <p className="flex justify-between font-bold">
              <span>{labels.changeLabel}</span>
              <span>{change.toFixed(2)} {labels.currencyCode}</span>
            </p>
          )}
        </div>
      )}
      <p className="mt-3 text-center text-[11px] text-muted-foreground print:text-black">{labels.thankYou}</p>
    </div>
  );
}
