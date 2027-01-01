import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";

/**
 * #943 A3: on a phone the order's record panels (calls, transfers, notes) start folded under one line with their
 * count, so the order and its next step come first. The panel keeps its own title for screen readers and for the
 * "⋯" lines that scroll to it (they open the fold first). Wide screens keep it open with no summary line. The tree
 * is the same on every width, so turning the phone never remounts a panel with a note half typed.
 */
export function PhoneFold({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  const phone = usePhoneLayout();
  return (
    <details open={phone ? undefined : true} className="group scroll-mt-20 no-print">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between rounded-2xl border border-border bg-card px-4 text-base font-semibold text-ink group-open:rounded-b-none group-open:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          {title}
          {count !== undefined && count > 0 && (
            <span className="tabular rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-muted-foreground">{count}</span>
          )}
        </span>
        <ChevronDown aria-hidden="true" size={18} className="text-muted-foreground transition-transform duration-[220ms] group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="max-md:[&>*]:rounded-t-none max-md:[&_h2]:sr-only">{children}</div>
    </details>
  );
}

/** Open the fold around an element (if any) and scroll to it, the fold's own line first. */
export function revealAndScroll(id: string) {
  const el = document.getElementById(id);
  const fold = el?.closest("details");
  fold?.setAttribute("open", "");
  (fold ?? el)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
}
