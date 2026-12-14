import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Minus, Plus, X, Package } from "lucide-react";
import type { CartItem } from "@/lib/cart/context";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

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

  const leave = () => {
    if (leaving) return;
    if (prefersReducedMotion()) { onRemove(item.product_id); return; }
    setLeaving(true);
    timer.current = window.setTimeout(() => onRemove(item.product_id), LEAVE_MS);
  };

  const href = `/${locale}/products/${item.slug}`;
  const stepBtn =
    "flex size-11 items-center justify-center text-ink transition-colors duration-[120ms] ease-d hover:bg-muted " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 sm:size-9";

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
            <span className="tabular text-[13px] text-muted-foreground">{item.price.toFixed(2)} AZN</span>
            <div className="mt-auto flex items-center justify-between gap-2">
              <div className="flex items-center overflow-hidden rounded-[10px] border border-input touch-manipulation">
                <button
                  type="button"
                  onClick={() => (item.quantity <= 1 ? leave() : onQty(item.product_id, item.quantity - 1))}
                  className={stepBtn}
                  aria-label={t("Aria.decreaseQuantity")}
                >
                  <Minus size={14} aria-hidden="true" />
                </button>
                <span
                  key={item.quantity}
                  className="d-fade tabular w-8 text-center text-sm font-semibold"
                  aria-live="polite"
                >
                  {item.quantity}
                </span>
                <button
                  type="button"
                  onClick={() => onQty(item.product_id, item.quantity + 1)}
                  disabled={item.quantity >= 99}
                  className={stepBtn}
                  aria-label={t("Aria.increaseQuantity")}
                >
                  <Plus size={14} aria-hidden="true" />
                </button>
              </div>
              <span className="tabular text-[15px] font-semibold text-ink">
                {(item.price * item.quantity).toFixed(2)} AZN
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
