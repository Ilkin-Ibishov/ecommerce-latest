import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/**
 * A panel that slides in from an edge (menu drawer, filters, cart on a phone). Built on the
 * Radix dialog, so it traps focus, closes on Escape and on a tap outside, and gives focus back
 * to the button that opened it. Design D only: radius 16 on the free edge, 220 ms slide.
 * Keyframes live in index.css (block "Shop window A"); reduced motion turns the slide off.
 */
const Sheet = DialogPrimitive.Root
const SheetTrigger = DialogPrimitive.Trigger
const SheetClose = DialogPrimitive.Close
const SheetTitle = DialogPrimitive.Title
const SheetDescription = DialogPrimitive.Description

const sheetVariants = cva(
  "fixed z-50 flex flex-col bg-background text-foreground shadow-xl outline-none",
  {
    variants: {
      side: {
        left:
          "inset-y-0 left-0 h-dvh w-[min(22rem,86vw)] rounded-r-2xl " +
          "motion-safe:data-[state=open]:animate-[d-sheet-left-in_280ms_var(--d-ease)_both] " +
          "motion-safe:data-[state=closed]:animate-[d-sheet-left-out_200ms_var(--d-ease)_both]",
        right:
          "inset-y-0 right-0 h-dvh w-[min(26rem,92vw)] rounded-l-2xl " +
          "motion-safe:data-[state=open]:animate-[d-sheet-right-in_280ms_var(--d-ease)_both] " +
          "motion-safe:data-[state=closed]:animate-[d-sheet-right-out_200ms_var(--d-ease)_both]",
        bottom:
          "inset-x-0 bottom-0 max-h-[90dvh] rounded-t-2xl pb-[env(safe-area-inset-bottom)] " +
          "motion-safe:data-[state=open]:animate-[d-sheet-up-in_280ms_var(--d-ease)_both] " +
          "motion-safe:data-[state=closed]:animate-[d-sheet-up-out_200ms_var(--d-ease)_both]",
      },
    },
    defaultVariants: { side: "left" },
  },
)

export interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>,
    VariantProps<typeof sheetVariants> {}

const SheetContent = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Content>, SheetContentProps>(
  ({ side, className, children, ...props }, ref) => (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        className={cn(
          "fixed inset-0 z-50 bg-foreground/40",
          "motion-safe:data-[state=open]:animate-[d-fade-in_220ms_var(--d-ease)_both]",
          "motion-safe:data-[state=closed]:animate-[d-fade-out_200ms_var(--d-ease)_both]",
        )}
      />
      <DialogPrimitive.Content ref={ref} className={cn(sheetVariants({ side }), className)} {...props}>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  ),
)
SheetContent.displayName = "SheetContent"

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetTitle, SheetDescription }
