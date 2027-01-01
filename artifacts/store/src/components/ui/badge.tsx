import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"
import { useThemeD } from "@/components/ui/use-theme-d"

const badgeVariants = cva(
  // @replit
  // Whitespace-nowrap: Badges should never wrap.
  "whitespace-nowrap inline-flex items-center rounded-[var(--radius-badge)] border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2" +
  " hover-elevate ",
  {
    variants: {
      variant: {
        default:
          // @replit shadow-xs instead of shadow, no hover because we use hover-elevate
          "border-transparent bg-primary text-primary-foreground shadow-xs",
        secondary:
          // @replit no hover because we use hover-elevate
          "border-transparent bg-secondary text-secondary-foreground",
        destructive:
          // @replit shadow-xs instead of shadow, no hover because we use hover-elevate
          "border-transparent bg-destructive text-destructive-foreground shadow-xs",
          // @replit shadow-xs" - use badge outline variable
        outline: "text-foreground border [border-color:var(--badge-outline)]",
        // Status pills (in stock, paid, low stock, waiting). Text stays dark enough to read on the tint.
        success: "border-transparent bg-green-500/15 text-green-700 dark:text-green-400",
        warning: "border-transparent bg-amber-500/15 text-amber-800 dark:text-amber-300",
        // Design D tones (see lib/design/tones.ts), mapped to the nearest base look.
        danger: "border-transparent bg-destructive/15 text-destructive",
        neutral: "border-transparent bg-secondary text-secondary-foreground",
        progress: "border-transparent bg-progress/15 text-progress",
        info: "border-transparent bg-secondary text-muted-foreground",
        ink: "border-transparent bg-foreground text-background",
      },
      // Design D only; the base look keeps one size.
      size: { default: "", sm: "", count: "" },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

/**
 * Design D: radius 6, flat tints that keep the text readable (AA), no hover lift (see use-theme-d.ts).
 * The tone variants (neutral, progress, success, warning, danger, info, ink) are the status pills of every
 * D screen; `count` is the round stock-number pill.
 */
const badgeVariantsD = cva(
  "whitespace-nowrap inline-flex items-center gap-1.5 border border-transparent font-semibold " +
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        secondary: "bg-secondary text-secondary-foreground",
        destructive: "bg-destructive text-destructive-foreground",
        outline: "border-input bg-background text-foreground",
        success: "bg-success/10 text-success",
        warning: "bg-warning/10 text-warning-text",
        danger: "bg-destructive/10 text-destructive-text",
        neutral: "bg-secondary text-ink",
        progress: "bg-progress-soft text-progress",
        info: "bg-secondary text-muted-foreground",
        ink: "bg-foreground text-background",
      },
      size: {
        default: "rounded-[6px] px-2 py-0.5 text-xs",
        sm: "rounded-[6px] px-1.5 py-0.5 text-xs",
        count: "min-h-7 gap-1 rounded-full px-2.5 text-[13px] tabular-nums",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  /** A small dot before the text, for live states such as "waiting". */
  dot?: boolean
}

function Badge({ className, variant, size, dot = false, children, ...props }: BadgeProps) {
  const variants = useThemeD() ? badgeVariantsD : badgeVariants
  return (
    <span className={cn(variants({ variant, size }), className)} {...props}>
      {dot && <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}

export { Badge, badgeVariants }
