import { useState, useCallback, useRef, useEffect } from "react";
import { cn } from "@/lib/utils";
import { ShoppingCart, Check, Loader2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

export interface AnimatedCartButtonProps {
  onAdd: () => Promise<void> | void;
  disabled?: boolean;
  className?: string;
  label?: string;
  size?: "sm" | "md" | "lg";
  /** Words shown beside the check mark after a successful add; screen-reader only when left out. */
  successLabel?: string;
}

export type ButtonState = "idle" | "loading" | "success" | "error";

const sizeClasses = {
  sm: "h-10 px-4 text-sm",
  md: "h-12 px-5 text-[15px]",
  lg: "h-14 px-6 text-base",
} as const;

const iconSizes = {
  sm: 14,
  md: 16,
  lg: 20,
} as const;

/**
 * AnimatedCartButton — shared "Add to Cart" button with state-machine animation.
 *
 * State machine:
 *   idle → loading → success → idle (after 1800ms)
 *   idle → loading → error   → idle (after 600ms)
 *
 * - Colour change via CSS transitions on background-color (design D accent button)
 * - Loading spinner only shown when onAdd is async (returns Promise)
 * - Success: checkmark icon + success-green background; dispatches `cart-badge-bounce` event
 * - Error: shake animation (3 oscillations, 4px, 400ms)
 * - pointer-events: none during non-idle states
 * - prefers-reduced-motion: skip transitions, show final state immediately
 */
export function AnimatedCartButton({
  onAdd,
  disabled = false,
  className,
  label,
  size = "md",
  successLabel,
}: AnimatedCartButtonProps) {
  const { t } = useI18n();
  const [state, setState] = useState<ButtonState>("idle");
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reducedMotion = useRef(false);

  useEffect(() => {
    reducedMotion.current = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
  }, []);

  // Cleanup timeouts on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  const handleClick = useCallback(async () => {
    if (state !== "idle" || disabled) return;

    const result = onAdd();
    const isAsync = result instanceof Promise;

    if (isAsync) {
      setState("loading");
    }

    try {
      if (isAsync) {
        await result;
      }
      setState("success");

      // Dispatch custom event for cart badge bounce
      window.dispatchEvent(new CustomEvent("cart-badge-bounce"));

      timeoutRef.current = setTimeout(() => {
        setState("idle");
      }, 1800);
    } catch {
      setState("error");
      timeoutRef.current = setTimeout(() => {
        setState("idle");
      }, 600);
    }
  }, [state, disabled, onAdd]);

  const isNonIdle = state !== "idle";
  const skipTransition = reducedMotion.current;

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled}
      aria-disabled={isNonIdle || disabled}
      aria-busy={state === "loading"}
      className={cn(
        // Design D accent button: press feedback, success turns green with a check mark.
        "d-press relative inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        "disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground",
        sizeClasses[size],
        !skipTransition && "transition-[background-color,color,transform] duration-[220ms] ease-(--ease-d)",
        (state === "idle" || state === "loading") && "bg-primary text-primary-foreground hover:bg-primary/90",
        state === "success" && "bg-success text-background",
        state === "error" && "bg-primary text-primary-foreground animate-cart-shake",
        isNonIdle && "pointer-events-none",
        className
      )}
    >
      {state === "loading" && (
        <Loader2 size={iconSizes[size]} className="animate-spin" aria-hidden />
      )}
      {state === "success" && <Check size={iconSizes[size]} className="d-pop" aria-hidden />}
      {(state === "idle" || state === "error") && <ShoppingCart size={iconSizes[size]} aria-hidden />}

      {(state === "idle" || state === "error") && (
        <span className="truncate">{label ?? t("ProductCard.addToCart")}</span>
      )}
      {state === "loading" && (
        <span className="sr-only">{t("StoreBrowse.product.adding")}</span>
      )}
      {state === "success" && (
        <span className={successLabel ? "d-fade truncate" : "sr-only"}>{successLabel ?? t("Aria.added")}</span>
      )}
    </button>
  );
}
