import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface CheckoutSectionProps {
  step: number;
  title: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * One numbered block of the checkout form (Design D): an ink step dot, a plain question as the heading,
 * then the fields. On the phone each block is a white card on the grey page; on wider screens the cards
 * melt into the white page and only spacing separates them.
 */
export function CheckoutSection({ step, title, hint, children, className }: CheckoutSectionProps) {
  const headingId = `checkout-step-${step}`;
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "d-rise flex flex-col gap-4 rounded-2xl bg-background p-4 sm:p-6 lg:rounded-none lg:p-0",
        className,
      )}
      style={{ "--i": step } as React.CSSProperties}
    >
      <h2 id={headingId} className="flex items-center gap-3 text-[17px] font-semibold text-ink sm:text-lg">
        <span
          aria-hidden="true"
          className="tabular flex size-[26px] shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-semibold text-background"
        >
          {step}
        </span>
        {title}
      </h2>
      {children}
      {hint && <p className="text-[13px] leading-relaxed text-muted-foreground">{hint}</p>}
    </section>
  );
}
