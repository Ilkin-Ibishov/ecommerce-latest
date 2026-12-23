import { formatDateTime } from "@/lib/format-date";
import { BoxPartsNote } from "./BoxPartsNote";
import { formatPercent } from "./line-discount";
import { formatReceiptPaymentLabel } from "./payment-channels-till";
import type { BoxPartLine } from "./types";

export interface ReceiptPayment {
  method: string;
  amount: number;
  channel_id?: string | null;
  markup_amount?: number | null;
  commission_pct?: number | null;
  commission_fixed?: number | null;
  commission_est?: number | null;
  channel_label?: string | null;
  bank_name?: string | null;
  term_months?: number | null;
  payment_channels?: { label?: string | null; bank_name?: string | null; term_months?: number | null } | null;
}

export interface ReceiptLine {
  line_no: number;
  quantity: number;
  charged_unit_price: number;
  net_line_total: number;
  /** The line's own discount: as typed, and the AZN off the whole line. */
  discount_type?: string | null;
  discount_value?: number | null;
  line_discount?: number;
  product_variants: {
    sku: string | null;
    products: { product_translations: { lang_code: string; title: string }[] } | null;
  } | null;
  parts?: BoxPartLine[]; // S13: a gift box line lists its parts
}

export interface ReceiptSaleData {
  sale_number: number;
  sold_at: string;
  payment_method: string;
  status: string;
  bundle_discount: number;
  owner_discount: number;
  total_amount: number;
  /** A hold pick-up: what the customer paid before (S4); payments of the sale are the rest. */
  deposit_amount?: number;
  cashier?: { full_name: string | null } | null;
  /** S6 + #407: each method the sale was paid with, and the till customer a debt part is on. */
  counter_sale_payments?: ReceiptPayment[];
  customer?: { name: string; phone: string } | null;
  lines: ReceiptLine[];
}

export interface ReceiptLabels {
  defaultTitle: string;
  salePrefix: string;
  voidedSuffix: string;
  cashierLabel: string;
  productFallback: string;
  inBox?: string; // S13: the label before a gift box's parts
  discountLabel: string;
  lineDiscountLabel?: string; // under a line that has its own discount
  totalLabel: string;
  depositLabel?: string;
  paidNowLabel?: string;
  paymentMethodLabel: string;
  paymentMethods: Record<string, string>;
  markupLabel?: string;
  monthsShort?: string;
  internalNote?: string;
  debtCustomerLabel?: string;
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
  const deposit = Number(sale.deposit_amount ?? 0);
  // A sale with no discount prints each line's exact amount: a hold pick-up of 3 at 10.00 shows 3 × 3.33 and
  // 10.00, not 9.99, so the lines add up to the total (S4 audit finding 7). With a discount the lines stay gross;
  // so does a line with its own discount, which is printed under it.
  const ownDiscount = (l: ReceiptLine) => Number(l.line_discount ?? 0);
  const lineAmount = (l: ReceiptLine) =>
    discount > 0 || ownDiscount(l) > 0 ? grossLineTotal(l.quantity, l.charged_unit_price) : Number(l.net_line_total);
  const lineSuffix = labels.showLineCurrency ? ` ${labels.currencyCode}` : "";
  const monthsShort = labels.monthsShort ?? "ay";
  const installmentMarkupPayment = (sale.counter_sale_payments ?? []).find((p) => Number(p.markup_amount ?? 0) > 0);
  const installmentMarkup = Number(installmentMarkupPayment?.markup_amount ?? 0);
  const singlePayment = sale.counter_sale_payments?.length === 1 ? sale.counter_sale_payments[0] : null;
  const paymentDisplay = singlePayment
    ? formatReceiptPaymentLabel(singlePayment, labels.paymentMethods, monthsShort)
    : (labels.paymentMethods[sale.payment_method] ?? sale.payment_method);

  return (
    <div id={id} className={className}>
      <p className="text-center text-base font-semibold">{shop.name || labels.defaultTitle}</p>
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
          <BoxPartsNote parts={l.parts} label={labels.inBox ?? ""} className="text-[11px] text-muted-foreground print:text-black" />
          <p className="flex justify-between tabular-nums">
            <span>{l.quantity} × {Number(l.charged_unit_price).toFixed(2)}</span>
            <span className="font-semibold">
              {lineAmount(l).toFixed(2)}
              {lineSuffix}
            </span>
          </p>
          {ownDiscount(l) > 0 && (
            <p className="flex justify-between pl-2 tabular-nums">
              <span>
                {labels.lineDiscountLabel}
                {l.discount_type === "percent" && ` ${formatPercent(l.discount_value ?? 0)}`}
              </span>
              <span>−{ownDiscount(l).toFixed(2)}{lineSuffix}</span>
            </p>
          )}
        </div>
      ))}
      <hr className="my-2 border-dashed border-border print:border-black" />
      {discount > 0 && (
        <p className="flex justify-between tabular-nums">
          <span>{labels.discountLabel}</span>
          <span>−{discount.toFixed(2)}{lineSuffix}</span>
        </p>
      )}
      {installmentMarkup > 0 && labels.markupLabel && (
        <p className="flex justify-between tabular-nums">
          <span>
            {labels.markupLabel}
            {(() => {
              const ch = installmentMarkupPayment?.channel_label ?? installmentMarkupPayment?.payment_channels?.label;
              const tm = installmentMarkupPayment?.term_months ?? installmentMarkupPayment?.payment_channels?.term_months;
              return ch && tm ? ` (${ch}, ${tm} ${monthsShort})` : "";
            })()}
          </span>
          <span>+{installmentMarkup.toFixed(2)}{lineSuffix}</span>
        </p>
      )}
      <p className="flex justify-between text-sm font-bold tabular-nums">
        <span>{labels.totalLabel}</span>
        <span>{Number(sale.total_amount).toFixed(2)} {labels.currencyCode}</span>
      </p>
      {deposit > 0 && labels.depositLabel && labels.paidNowLabel && (
        <>
          <p className="flex justify-between tabular-nums">
            <span>{labels.depositLabel}</span>
            <span>−{deposit.toFixed(2)} {labels.currencyCode}</span>
          </p>
          <p className="flex justify-between font-semibold tabular-nums">
            <span>{labels.paidNowLabel}</span>
            <span>{((Math.round(Number(sale.total_amount) * 100) - Math.round(deposit * 100)) / 100).toFixed(2)} {labels.currencyCode}</span>
          </p>
        </>
      )}
      <p className="mt-1">
        {labels.paymentMethodLabel} {paymentDisplay}
      </p>
      {(sale.counter_sale_payments?.length ?? 0) > 1 && (
        <div className="tabular-nums">
          {sale.counter_sale_payments!.map((p) => (
            <p key={p.method} className="flex justify-between">
              <span>{formatReceiptPaymentLabel(p, labels.paymentMethods, monthsShort)}</span>
              <span>{Number(p.amount).toFixed(2)} {labels.currencyCode}</span>
            </p>
          ))}
        </div>
      )}
      {sale.customer && labels.debtCustomerLabel
        && (sale.payment_method === "debt" || sale.counter_sale_payments?.some((p) => p.method === "debt")) && (
        <p>{labels.debtCustomerLabel} {sale.customer.name}, {sale.customer.phone}</p>
      )}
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
      {labels.internalNote && (
        <p className="mt-2 text-center text-[10px] text-muted-foreground print:text-black">{labels.internalNote}</p>
      )}
      <p className="mt-2 text-center text-[11px] text-muted-foreground print:text-black">{labels.thankYou}</p>
    </div>
  );
}
