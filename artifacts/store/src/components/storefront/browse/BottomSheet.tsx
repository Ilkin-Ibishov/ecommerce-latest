import { useRef, type ReactNode, type PointerEvent } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { usePresence } from "./usePresence";

/**
 * Design D bottom sheet (MShopListing board): slides up from the bottom on phone and tablet, closes on
 * Escape, a tap on the dimmed page, the close button or a downward drag of the top bar. Radix Dialog
 * traps focus, locks page scroll and gives focus back to the button that opened it.
 */
export function BottomSheet({ open, onOpenChange, title, headerAction, footer, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  headerAction?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { mounted, shown } = usePresence(open);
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
    panel.style.transition = "";
    panel.style.translate = "";
    if (dy > 96) onOpenChange(false);
  };

  return (
    <DialogPrimitive.Root open={mounted} onOpenChange={(next) => { if (!next) onOpenChange(false); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            "fixed inset-0 z-50 bg-foreground/50 transition-opacity duration-[260ms] ease-(--ease-d) motion-reduce:transition-none",
            shown ? "opacity-100" : "opacity-0",
          )}
        />
        <DialogPrimitive.Content
          ref={panelRef}
          aria-describedby={undefined}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col bg-background shadow-xl outline-none",
            "rounded-t-2xl md:bottom-6 md:mx-auto md:w-[560px] md:rounded-2xl",
            "transition-[translate,opacity] duration-[260ms] ease-(--ease-d) motion-reduce:transition-none",
            shown ? "translate-y-0 opacity-100" : "translate-y-full opacity-0 md:translate-y-8",
          )}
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
              <DialogPrimitive.Title className="text-[19px] font-semibold tracking-[-0.01em]">{title}</DialogPrimitive.Title>
              <div className="flex items-center gap-1">
                {headerAction}
                <DialogPrimitive.Close
                  aria-label={t("Aria.close")}
                  className="d-press -mr-2 flex size-11 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X size={20} />
                </DialogPrimitive.Close>
              </div>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 md:px-6">{children}</div>
          {footer && (
            <div className="shrink-0 border-t border-border px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:px-6 md:pb-5">
              {footer}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
