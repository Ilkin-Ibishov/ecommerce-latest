import { forwardRef } from "react";
import { Check, Eye, Plus, ShoppingBag } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { resolveProductCtaLabel } from "@/lib/storefront/option-choice";

/**
 * Card actions over the image. Touch screens: one permanent 44 px accent "+" in the corner
 * (no hover there). Mouse and trackpad: a white bar rises from the bottom on hover or keyboard
 * focus with "Add to cart" and quick view. It is one add button in both looks, so the card has
 * a single "add to cart" control for tests and screen readers.
 */
export const ProductCardActions = forwardRef<
  HTMLButtonElement,
  {
    canAdd: boolean;
    added: boolean;
    /** Multi-variant product: the button opens the product page to choose an option. */
    chooseOptions?: boolean;
    onAdd: (e: React.MouseEvent) => void;
    onQuickView: (e: React.MouseEvent) => void;
  }
>(function ProductCardActions({ canAdd, added, chooseOptions = false, onAdd, onQuickView }, quickViewRef) {
  const { t } = useI18n();
  const addLabel = resolveProductCtaLabel(t, { chooseOptions });
  return (
    <div
      className={cn(
        "absolute bottom-2 right-2 flex justify-end gap-1.5",
        "can-hover:inset-x-2.5 can-hover:bottom-2.5 can-hover:right-2.5 can-hover:rounded-xl can-hover:bg-background/95 can-hover:p-1.5",
        "can-hover:shadow-[0_8px_24px_hsl(var(--foreground)/0.10)] can-hover:backdrop-blur",
        "can-hover:translate-y-2 can-hover:opacity-0 can-hover:transition-[opacity,transform] can-hover:duration-[220ms] can-hover:ease-d",
        "can-hover:group-hover:translate-y-0 can-hover:group-hover:opacity-100",
        "can-hover:group-focus-within:translate-y-0 can-hover:group-focus-within:opacity-100",
        "motion-reduce:can-hover:translate-y-0",
      )}
    >
      {canAdd && (
        <button
          type="button"
          onClick={onAdd}
          aria-label={addLabel}
          className={cn(
            "d-press grid h-11 w-11 place-items-center rounded-[10px] text-sm font-semibold",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            "can-hover:flex can-hover:h-10 can-hover:w-auto can-hover:flex-1 can-hover:items-center can-hover:justify-center can-hover:gap-2 can-hover:px-3",
            added ? "bg-success text-white" : "bg-primary text-primary-foreground hover:bg-primary/90",
          )}
        >
          {added ? (
            <Check size={18} strokeWidth={2.5} aria-hidden="true" className="d-pop" />
          ) : (
            <>
              <Plus size={22} strokeWidth={2} aria-hidden="true" className="can-hover:hidden" />
              <ShoppingBag size={16} strokeWidth={2} aria-hidden="true" className="hidden can-hover:block" />
            </>
          )}
          <span aria-hidden="true" className="hidden truncate can-hover:inline">
            {added ? t("Aria.added") : addLabel}
          </span>
        </button>
      )}
      <button
        ref={quickViewRef}
        type="button"
        onClick={onQuickView}
        aria-label={t("QuickView.button")}
        className={cn(
          "d-press hidden h-10 w-10 shrink-0 place-items-center rounded-[10px] border border-input bg-background text-foreground hover:bg-muted",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring can-hover:grid",
        )}
      >
        <Eye size={17} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
});
