import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { stockTonePill, type StockTone } from "./stock-tone";

interface Props {
  tone: StockTone;
  children: ReactNode;
  className?: string;
  title?: string;
}

/** Stock number as a soft pill: red when out, amber when low, grey otherwise. Tabular digits. */
export function StockLevel({ tone, children, className, title }: Props) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex min-h-7 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[13px] font-semibold tabular-nums",
        stockTonePill[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
