import { useId, useState, type ReactNode } from "react";
import { ChevronDown, Package, X } from "lucide-react";
import type { CartItem } from "@/lib/cart/context";
import { cartItemKey } from "@/lib/cart/validation";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { cn } from "@/lib/utils";
import { QuantityStepper } from "@/components/ui/quantity-stepper";

interface CheckoutSummaryProps {
  items: CartItem[];
  onRemove: (productId: string) => void;
  onUpdateQty?: (productId: string, quantity: number) => void;
  subtotal: number;
  /** #913: the gift's packaging, a line of its own under the items' subtotal. */
  wrapLine?: { label: string; amount: number } | null;
  /** Discount amount when a coupon is applied, otherwise null. */
  discount: number | null;
  /** The delivery line value (fee, "Free", or "told at confirmation"). */
  deliveryValue: ReactNode;
  totalLabel: string;
  totalAmount: number;
  /** Free-delivery bar, if the shop has a threshold. */
  progress?: ReactNode;
  coupon: ReactNode;
  footnote?: ReactNode;
  /** Desktop submit button; the phone uses the sticky bar instead. */
  submit: ReactNode;
}

/**
 * Order summary. Desktop: a grey panel that sticks beside the form, always open. Phone and tablet: a card
 * above the form that folds open from a one-line "Cart · N items · total" bar.
 */
export function CheckoutSummary({
  items, onRemove, onUpdateQty, subtotal, wrapLine = null, discount, deliveryValue, totalLabel, totalAmount, progress, coupon, footnote, submit,
}: CheckoutSummaryProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const count = items.reduce((n, i) => n + i.quantity, 0);
  const countLabel = t("StoreBuy.account.itemsCount").replace("{count}", String(count));

  return (
    <aside
      aria-label={t("Checkout.orderSummary")}
      className="d-rise min-w-0 rounded-2xl bg-background p-4 sm:p-6 lg:bg-muted"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-[10px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
      >
        <span className="text-[15px] font-semibold text-ink">{countLabel}</span>
        <span className="flex items-center gap-2">
          <span className="tabular text-[15px] font-semibold text-ink">{formatAzn(totalAmount)}</span>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={cn("text-muted-foreground transition-transform duration-[220ms] ease-d motion-reduce:transition-none", open && "rotate-180")}
          />
        </span>
      </button>
      <h2 className="hidden text-lg font-semibold text-ink lg:block">{t("Checkout.orderSummary")} · {countLabel}</h2>

      <div
        id={bodyId}
        className={cn(
          "grid min-w-0 grid-cols-[minmax(0,1fr)] transition-[grid-template-rows,visibility] duration-[220ms] ease-d motion-reduce:transition-none lg:visible lg:grid-rows-[1fr]",
          open ? "visible grid-rows-[1fr]" : "invisible grid-rows-[0fr]",
        )}
      >
        <div className="min-h-0 min-w-0 overflow-hidden">
          <div className="flex flex-col gap-5 pt-4">
            <ul className="flex flex-col gap-3.5">
              {items.map((item) => {
                const lineKey = cartItemKey(item);
                const hasDiscount = item.original_price != null && item.original_price > item.price;
                return (
                <li key={lineKey} className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-3">
                  <span className="size-14 overflow-hidden rounded-[10px] bg-secondary">
                    {item.image ? (
                      <img src={item.image} alt={item.title} loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-subtle">
                        <Package size={18} aria-hidden="true" />
                      </span>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="line-clamp-2 text-sm leading-snug text-ink">{item.title}</span>
                    {item.variant_label && (
                      <span className="text-xs text-muted-foreground">{item.variant_label}</span>
                    )}
                    {onUpdateQty ? (
                      <QuantityStepper
                        size="sm"
                        value={item.quantity}
                        canIncrease={item.quantity < 99}
                        onDecrease={() => onUpdateQty(lineKey, item.quantity - 1)}
                        onIncrease={() => onUpdateQty(lineKey, item.quantity + 1)}
                        className="w-fit"
                      />
                    ) : (
                      <span className="tabular text-[13px] text-muted-foreground">×{item.quantity}</span>
                    )}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="flex flex-col items-end tabular">
                      {hasDiscount && (
                        <span className="text-xs text-muted-foreground line-through">
                          {formatAzn(item.original_price! * item.quantity)}
                        </span>
                      )}
                      <span className={cn("text-sm font-semibold", hasDiscount ? "text-destructive" : "text-ink")}>
                        {formatAzn(item.price * item.quantity)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemove(lineKey)}
                      aria-label={t("Aria.removeItem")}
                      className="-mr-2 flex size-11 items-center justify-center rounded-[10px] text-subtle transition-colors duration-[120ms] hover:bg-background hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-9"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </span>
                </li>
                );
              })}
            </ul>

            {progress}
            {coupon}

            <div className="tabular flex flex-col gap-2 border-t border-border pt-4 text-[15px]">
              <div className="flex justify-between gap-3"><span className="min-w-0 text-muted-foreground">{t("Checkout.subtotal")}</span><span className="shrink-0 text-ink">{formatAzn(subtotal)}</span></div>
              {wrapLine && (
                <div className="flex justify-between gap-3"><span className="min-w-0 text-muted-foreground">{wrapLine.label}</span><span className="shrink-0 text-ink">{wrapLine.amount === 0 ? t("StoreBuy.gift.wrapFree") : formatAzn(wrapLine.amount)}</span></div>
              )}
              {discount !== null && (
                <div className="flex justify-between gap-3 text-success"><span className="min-w-0">{t("Checkout.discount")}</span><span className="shrink-0">-{formatAzn(discount)}</span></div>
              )}
              <div className="flex justify-between gap-3"><span className="min-w-0 text-muted-foreground">{t("Checkout.delivery")}</span><span className="text-right">{deliveryValue}</span></div>
              <div className="flex items-baseline justify-between gap-3 pt-2 text-xl font-semibold text-ink">
                <span className="min-w-0">{totalLabel}</span>
                <span key={totalAmount.toFixed(2)} className="d-fade shrink-0">{formatAzn(totalAmount)}</span>
              </div>
            </div>

            {footnote}
            <div className="hidden lg:block">{submit}</div>
          </div>
        </div>
      </div>
    </aside>
  );
}
