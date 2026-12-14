import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The phone's sticky bottom action: it stays above the screen's lower edge while the page scrolls,
 * with a white backdrop and a 1 px line. From tablet up it is an ordinary row in the page flow.
 */
export function PhoneActionBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "sticky bottom-0 z-10 -mx-4 flex items-center gap-2 border-t border-border bg-background/95 px-4 py-3 backdrop-blur",
        "pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none",
        className,
      )}
    >
      {children}
    </div>
  );
}
