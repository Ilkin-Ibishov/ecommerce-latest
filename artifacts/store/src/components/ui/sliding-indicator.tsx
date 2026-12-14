import type { CSSProperties } from "react"

import { cn } from "@/lib/utils"
import type { IndicatorRect } from "@/components/ui/use-sliding-indicator"

/**
 * underline: 2 px ink line under the chosen tab or link.
 * pill: the white raised pill of a segmented control.
 * dash: a short 24 px ink dash on top of the chosen item (phone bottom bar).
 */
export type SlidingIndicatorVariant = "underline" | "pill" | "dash"

const VARIANT: Record<SlidingIndicatorVariant, string> = {
  underline: "h-0.5 rounded-full bg-foreground forced-colors:bg-[CanvasText]",
  pill: "rounded-[9px] bg-background shadow-[0_1px_3px_hsl(var(--foreground)/0.12)]",
  dash: "h-0.5 w-6 rounded-full bg-foreground",
}

function place(variant: SlidingIndicatorVariant, { x, y, width, height }: IndicatorRect): CSSProperties {
  if (variant === "pill") return { width, height, transform: `translate(${x}px, ${y}px)` }
  if (variant === "dash") return { transform: `translate(${x + width / 2 - 12}px, ${y}px)` }
  return { width, transform: `translate(${x}px, ${y + height - 2}px)` }
}

/**
 * The one moving part of every design D tab row, segmented control and nav bar: feed it the box
 * from `useSlidingIndicator` and it slides there (220 ms, D easing, still under reduced motion).
 */
export function SlidingIndicator({
  rect,
  variant = "underline",
  className,
}: {
  rect: IndicatorRect | null
  variant?: SlidingIndicatorVariant
  className?: string
}) {
  if (!rect) return null
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute left-0 top-0",
        "motion-safe:transition-[transform,width,height] motion-safe:duration-[var(--d-change,220ms)] motion-safe:ease-d",
        VARIANT[variant],
        className,
      )}
      style={place(variant, rect)}
    />
  )
}
