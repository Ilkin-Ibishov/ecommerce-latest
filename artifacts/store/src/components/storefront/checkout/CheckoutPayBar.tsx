import { cn } from "@/lib/utils";
import { CheckoutSubmit, type CheckoutSubmitProps } from "./CheckoutSubmit";

export interface CheckoutPayBarProps extends CheckoutSubmitProps {
  totalLabel: string;
  totalAmount: number;
  note: string;
}

/**
 * Phone and tablet: the total and the place-order button stay pinned to the bottom of the screen,
 * above the shop's bottom navigation. Hidden from the desktop width up, where the summary holds the button.
 */
export function CheckoutPayBar({ totalLabel, totalAmount, note, ...submit }: CheckoutPayBarProps) {
  return (
    <div
      className={cn(
        "fixed inset-x-0 z-[45] border-t border-border bg-background/95 px-4 pb-3 pt-3 backdrop-blur supports-[backdrop-filter]:bg-background/85 lg:hidden",
        "bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] md:bottom-0 md:pb-[max(0.75rem,env(safe-area-inset-bottom))]",
      )}
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="truncate text-[13px] text-muted-foreground">{totalLabel} · {note}</span>
          <strong className="tabular shrink-0 text-xl font-bold text-ink">{totalAmount.toFixed(2)} AZN</strong>
        </div>
        <CheckoutSubmit {...submit} />
      </div>
    </div>
  );
}
