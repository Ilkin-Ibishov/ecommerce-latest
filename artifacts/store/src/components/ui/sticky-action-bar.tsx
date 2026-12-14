import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * The bars below sit right above the phone's bottom navigation. Each nav's height lives in a CSS
 * variable set in index.css (0 from tablet up, where the navs hide), so a bar never covers the nav
 * and pads for the home indicator only when nothing is under it.
 */
const stickyActionBarVariants = cva(
  "border-t border-border bg-background/95 px-4 pt-3 backdrop-blur supports-[backdrop-filter]:bg-background/85",
  {
    variants: {
      nav: {
        admin: "bottom-[var(--admin-bottom-nav-h,0px)] pb-[max(0.75rem,calc(env(safe-area-inset-bottom,0px)_-_var(--admin-bottom-nav-h,0px)))]",
        store: "bottom-[var(--store-bottom-nav-h,0px)] pb-[max(0.75rem,calc(env(safe-area-inset-bottom,0px)_-_var(--store-bottom-nav-h,0px)))]",
      },
      /** sticky: stays in the page flow and bleeds to the page edges; fixed: floats over the page. */
      placement: {
        sticky: "sticky z-10 -mx-4 md:-mx-6 md:px-6",
        fixed: "fixed inset-x-0 z-[45]",
      },
      /** From tablet up the bar can turn back into an ordinary row in the page flow. */
      inlineFrom: {
        none: "",
        md: "md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none",
      },
    },
    defaultVariants: { nav: "admin", placement: "sticky", inlineFrom: "none" },
  },
);

export type StickyActionBarProps = HTMLAttributes<HTMLDivElement> & VariantProps<typeof stickyActionBarVariants>;

/** The one bottom action bar: save bars, pay bars, add-to-cart and the phone's main action. */
export function StickyActionBar({ nav, placement, inlineFrom, className, ...rest }: StickyActionBarProps) {
  return <div className={cn(stickyActionBarVariants({ nav, placement, inlineFrom }), className)} {...rest} />;
}
