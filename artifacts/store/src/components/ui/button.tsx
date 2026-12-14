import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"
import { useThemeD } from "@/components/ui/use-theme-d"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-control)] text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0" +
" hover-elevate active-elevate-2",
  {
    variants: {
      variant: {
        // Ink is the main button of the base theme; the accent fills only campaign blocks.
        default:
           "bg-foreground text-background border border-foreground",
        accent:
           "bg-primary text-primary-foreground border border-primary-border",
        destructive:
          "bg-destructive text-destructive-foreground shadow-sm border-destructive-border",
        outline:
          // @replit Shows the background color of whatever card / sidebar / accent background it is inside of.
          // Inherits the current text color. Uses shadow-xs. no shadow on active
          // No hover state
          " border [border-color:var(--button-outline)] shadow-xs active:shadow-none ",
        secondary:
          // @replit border, no hover, no shadow, secondary border.
          "border bg-secondary text-secondary-foreground border border-secondary-border ",
        // @replit no hover, transparent border
        ghost: "border border-transparent",
        link: "text-brand underline-offset-4 hover:underline",
        // Design D only (see buttonVariantsD); mapped to the nearest base look so the type stays shared.
        quiet: "border border-transparent",
        quietDanger: "border border-transparent",
        outlineDanger: " border [border-color:var(--button-outline)] shadow-xs active:shadow-none ",
      },
      size: {
        // @replit changed sizes
        default: "min-h-9 px-4 py-2",
        sm: "min-h-8 px-3 text-xs",
        lg: "min-h-10 px-8",
        // Design-system touch sizes: M 48, L 56 (S 40 is not needed yet).
        md: "min-h-12 px-6 text-base",
        xl: "min-h-14 px-8 text-base",
        icon: "h-9 w-9",
        // Design D only (see buttonVariantsD).
        touch: "min-h-12 px-6 text-base",
        iconRow: "h-9 w-9",
        iconBare: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/**
 * Design D (shop window and admin, see use-theme-d.ts): the main action is filled with the shop's
 * accent (semibold), outline is a 1 px line in the input colour, ghost gets the muted background on
 * hover, radius 10 px, press feedback (`d-press`) and an accent focus ring. Controls are 44 px on phones.
 * Use it through <Button>, or call `dButtonVariants()` for a link that looks like a button.
 */
const SVG_16 = "[&_svg]:size-4"
const buttonVariantsD = cva(
  "d-press inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] text-sm font-medium " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background " +
    "disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary font-semibold text-primary-foreground hover:bg-primary/90",
        accent: "bg-primary font-semibold text-primary-foreground hover:bg-primary/90",
        destructive: "bg-destructive font-semibold text-destructive-foreground hover:bg-destructive/90",
        outline: "border border-input bg-background text-foreground hover:bg-muted hover:border-foreground/25",
        secondary: "bg-secondary text-secondary-foreground hover:bg-foreground/[0.08]",
        ghost: "text-foreground hover:bg-muted",
        link: "text-brand underline-offset-4 hover:underline",
        /** Grey icon or text action in rows and toolbars; ink on hover. */
        quiet: "text-muted-foreground hover:bg-muted hover:text-foreground",
        /** Grey icon action that deletes; red on hover. */
        quietDanger: "text-muted-foreground hover:bg-destructive/10 hover:text-destructive",
        /** Destructive second action (delete, cancel a receipt): white with a red line. */
        outlineDanger: "border border-destructive/30 bg-background text-destructive hover:bg-destructive/10",
      },
      size: {
        default: `min-h-10 px-4 py-2 max-md:min-h-11 ${SVG_16}`,
        sm: `min-h-9 px-3 text-[13px] ${SVG_16}`,
        lg: `min-h-12 px-6 text-base ${SVG_16}`,
        md: `min-h-12 px-6 text-base ${SVG_16}`,
        xl: `min-h-[52px] px-6 text-base font-semibold ${SVG_16}`,
        /** Shop window main actions and empty-state actions: 48 px, 15 px text. */
        touch: `min-h-12 px-5 text-[15px] ${SVG_16}`,
        icon: `h-10 w-10 max-md:h-11 max-md:w-11 ${SVG_16}`,
        /** Icon action in a table row: 44 px on a phone, 36 px from tablet. */
        iconRow: `size-11 md:size-9 ${SVG_16}`,
        /** 44 px icon button that keeps its icon's own size (header icons are 20–22 px). */
        iconBare: "relative size-11 shrink-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/** The design D button classes, for links and other elements styled as a button. */
export function dButtonVariants(props?: Parameters<typeof buttonVariantsD>[0]): string {
  return cn(buttonVariantsD(props))
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    const variants = useThemeD() ? buttonVariantsD : buttonVariants
    return (
      <Comp
        className={cn(variants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
