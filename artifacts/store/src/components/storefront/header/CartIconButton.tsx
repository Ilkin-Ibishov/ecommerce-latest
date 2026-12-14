import { useCallback, useEffect, useRef } from "react";
import { ShoppingBag } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCart } from "@/lib/cart/context";
import { useI18n } from "@/lib/i18n/context";

import { dButtonVariants } from "@/components/ui/button";
/** Accent-filled count on the cart icon. It pops when the count changes (keyed remount + `.d-pop`). */
export function CartCountBadge({
  count,
  badgeRef,
  className,
}: {
  count: number;
  badgeRef?: React.Ref<HTMLSpanElement>;
  className?: string;
}) {
  if (count <= 0) return null;
  return (
    <span
      key={count}
      ref={badgeRef}
      aria-hidden="true"
      className={cn(
        "d-pop absolute grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1",
        "text-[11px] font-semibold leading-none text-primary-foreground tabular ring-2 ring-background",
        className,
      )}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

/**
 * Header cart button (md and up; phones use the bottom bar). Keeps the old contract: the
 * `cart-badge-bounce` window event, sent after a successful add, replays the bounce animation.
 */
export function CartIconButton({ onClick }: { onClick: () => void }) {
  const { itemCount } = useCart();
  const { t } = useI18n();
  const badgeRef = useRef<HTMLSpanElement>(null);

  const handleBadgeBounce = useCallback(() => {
    const badge = badgeRef.current;
    if (!badge) return;
    // Under design D the badge's own `.d-pop` is the bounce; replay it (it would also outrank
    // `.animate-badge-bounce`, which stays the fallback outside D).
    const cls = document.body.classList.contains("theme-d") ? "d-pop" : "animate-badge-bounce";
    badge.classList.remove(cls);
    // Force reflow so re-adding the class restarts the animation
    void badge.offsetWidth;
    badge.classList.add(cls);
  }, []);

  useEffect(() => {
    window.addEventListener("cart-badge-bounce", handleBadgeBounce);
    return () => window.removeEventListener("cart-badge-bounce", handleBadgeBounce);
  }, [handleBadgeBounce]);

  return (
    <button type="button" onClick={onClick} className={cn(dButtonVariants({ variant: "ghost", size: "iconBare" }), "hidden md:inline-flex")} aria-label={t("Aria.cart")}>
      <ShoppingBag size={22} strokeWidth={1.6} aria-hidden="true" />
      <CartCountBadge count={itemCount} badgeRef={badgeRef} className="right-0.5 top-1" />
    </button>
  );
}
