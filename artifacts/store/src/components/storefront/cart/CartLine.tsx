import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { X, Package } from "lucide-react";
import type { CartItem } from "@/lib/cart/context";
import { cartItemKey } from "@/lib/cart/validation";
import { useI18n } from "@/lib/i18n/context";
import { formatAzn } from "@/lib/format-money";
import { cn } from "@/lib/utils";
import { QuantityStepper } from "@/components/ui/quantity-stepper";

/** Collapse length for a removed line (Design D "change" timing). */
const LEAVE_MS = 220;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface CartLineProps {
  item: CartItem;
  locale: string;
  index: number;
  onNavigate: () => void;
  onQty: (productId: string, quantity: number) => void;
  onRemove: (productId: string) => void;
}

/**
 * One line in the cart sheet: picture, name, unit price, quantity stepper and line total.
 * Removing (or stepping below 1) first folds the row shut, then drops it from the cart, so the list
 * below slides up instead of jumping. With reduced motion the row goes at once.
 */
export function CartLine({ item, locale, index, onNavigate, onQty, onRemove }: CartLineProps) {
  const { t } = useI18n();
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);

  const lineKey = cartItemKey(item);
  const leave = () => {
    if (leaving) return;
    if (prefersReducedMotion()) { onRemove(lineKey); return; }
    setLeaving(true);
    timer.current = window.setTimeout(() => onRemove(lineKey), LEAVE_MS);
  };

  const hasDiscount = item.original_price != null && item.original_price > item.price;
  const href = `/${locale}/products/${item.slug}${item.variant_id ? `?variant=${encodeURIComponent(item.variant_id)}` : ""}`;
  return (
    <li
      className={cn(
        "d-rise grid transition-[grid-template-rows,opacity] duration-[220ms] ease-d motion-reduce:transition-none",
        leaving ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
      )}
      style={{ "--i": index } as React.CSSProperties}
      aria-hidden={leaving || undefined}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="flex gap-3 border-b border-border py-4">
          <Link
            href={href}
            onClick={onNavigate}
            tabIndex={-1}
            className="group block h-20 w-16 shrink-0 overflow-hidden rounded-[10px] bg-muted"
          >
            {item.image ? (
              <img
                src={item.image}
                alt={item.title}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-[400ms] ease-d group-hover:scale-[1.03] motion-reduce:transition-none"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-subtle">
                <Package size={20} aria-hidden="true" />
              </span>
            )}
          </Link>

          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex items-start gap-2">
              <Link
                href={href}
                onClick={onNavigate}
                className="line-clamp-2 flex-1 text-sm font-medium leading-snug text-ink transition-colors hover:text-text-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
              >
                {item.title}
              </Link>
            </div>
            {item.variant_label && (
              <span className="text-xs text-muted-foreground">{item.variant_label}</span>
            )}
            <span className="flex flex-wrap items-baseline gap-x-2 tabular text-[13px]">
              <span className={cn(hasDiscount ? "font-medium text-destructive" : "text-muted-foreground")}>
                {formatAzn(item.price)}
              </span>
              {hasDiscount && (
                <span className="text-muted-foreground line-through">
                  {formatAzn(item.original_price)}
                </span>
              )}
            </span>
            <div className="mt-auto flex items-center justify-between gap-2">
              <QuantityStepper
                size="sm"
                value={item.quantity}
                canDecrease
                canIncrease={item.quantity < 99}
                onDecrease={() => (item.quantity <= 1 ? leave() : onQty(lineKey, item.quantity - 1))}
                onIncrease={() => onQty(lineKey, item.quantity + 1)}
              />
              <span className="flex flex-col items-end tabular">
                {hasDiscount && (
                  <span className="text-xs text-muted-foreground line-through">
                    {formatAzn(item.original_price! * item.quantity)}
                  </span>
                )}
                <span className={cn("text-[15px] font-semibold", hasDiscount ? "text-destructive" : "text-ink")}>
                  {formatAzn(item.price * item.quantity)}
                </span>
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={leave}
            className="-mr-2 -mt-2 flex size-11 shrink-0 items-center justify-center self-start rounded-[10px] text-muted-foreground transition-colors duration-[120ms] ease-d hover:bg-muted hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-9 sm:mr-0 sm:mt-0"
            aria-label={t("Aria.removeItem")}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </li>
  );
}
