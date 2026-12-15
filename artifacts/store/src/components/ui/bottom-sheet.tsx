import { useRef, type ReactNode, type PointerEvent } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "./sheet";

/**
 * Design D bottom sheet: slides up from the bottom (a floating card from tablet up) with a title,
 * a close button and an optional footer. Closes on Escape, a tap on the dimmed page, the close
 * button or a downward drag of the top bar; Radix traps focus and gives it back on close.
 */
export function BottomSheet({ open, onOpenChange, title, headerAction, footer, children, className, bodyClassName }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  headerAction?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  const { t } = useI18n();
  const panelRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; dy: number } | null>(null);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, a")) return;
    drag.current = { y: e.clientY, dy: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || !panelRef.current) return;
    drag.current.dy = Math.max(0, e.clientY - drag.current.y);
    panelRef.current.style.transition = "none";
    panelRef.current.style.translate = `0 ${drag.current.dy}px`;
  };
  const onPointerUp = () => {
    const panel = panelRef.current;
    const dy = drag.current?.dy ?? 0;
    drag.current = null;
    if (!panel) return;
    // Far enough: close from where the finger let go; otherwise spring back.
    if (dy > 96) return onOpenChange(false);
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    panel.style.transition = reduced ? "none" : "translate var(--d-change) var(--d-ease)";
    panel.style.translate = "";
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        ref={panelRef}
        side="bottom"
        aria-describedby={undefined}
        className={cn("max-h-[88dvh] pb-0 md:bottom-6 md:mx-auto md:w-[560px] md:rounded-2xl", className)}
      >
        <div
          className="shrink-0 touch-none select-none px-4 pt-2.5 pb-3 md:px-6 md:pt-4"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <span aria-hidden className="mx-auto mb-3 block h-1 w-10 rounded-full bg-input md:hidden" />
          <div className="flex items-center justify-between gap-3">
            <SheetTitle className="text-xl font-semibold tracking-[-0.01em]">{title}</SheetTitle>
            <div className="flex items-center gap-1">
              {headerAction}
              <SheetClose
                aria-label={t("Aria.close")}
                className="d-press -mr-2 flex size-11 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X size={20} aria-hidden="true" />
              </SheetClose>
            </div>
          </div>
        </div>
        <div
          className={cn(
            "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 md:px-6",
            footer ? "pb-4" : "pb-[max(1rem,env(safe-area-inset-bottom))] md:pb-5",
            bodyClassName,
          )}
        >
          {children}
        </div>
        {footer && (
          <div className="shrink-0 border-t border-border px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:px-6 md:pb-5">
            {footer}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
