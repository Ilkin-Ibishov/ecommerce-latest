import { StickyActionBar } from "@/components/ui/sticky-action-bar";
import { formatAzn } from "@/lib/format-money";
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
    <StickyActionBar nav="store" placement="fixed" className="lg:hidden">
      <div className="mx-auto flex max-w-2xl flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[13px] font-medium text-ink">{totalLabel}</span>
            <p className="text-xs leading-snug text-muted-foreground">{note}</p>
          </div>
          <strong className="tabular shrink-0 text-xl font-bold text-ink">{formatAzn(totalAmount)}</strong>
        </div>
        <CheckoutSubmit {...submit} />
      </div>
    </StickyActionBar>
  );
}
