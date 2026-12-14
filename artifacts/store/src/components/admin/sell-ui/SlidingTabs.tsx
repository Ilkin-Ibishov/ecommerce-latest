import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";

export interface SlidingTab {
  key: string;
  label: ReactNode;
  /** A filter kept in the URL renders as a link; otherwise the tab is a button. */
  href?: string;
  onSelect?: () => void;
  count?: number;
  /** "alert" fills the count red, for work that waits (new orders). */
  countTone?: "alert" | "muted";
  testId?: string;
  disabled?: boolean;
}

/**
 * Design D status filter: the text stays in place and a 2 px ink line slides under the chosen one
 * (220 ms, off under reduced motion). It scrolls sideways on a phone and keeps the chosen tab in view.
 * The chosen tab says so to screen readers with aria-current (links) or aria-pressed (buttons).
 */
export function SlidingTabs({
  items,
  active,
  ariaLabel,
  className,
  asTabs = false,
}: {
  items: SlidingTab[];
  active: string;
  ariaLabel: string;
  className?: string;
  /** Buttons that switch views in place keep the tab pattern (role tablist, tab, aria-selected). */
  asTabs?: boolean;
}) {
  const Wrapper = asTabs ? "div" : "nav";
  const scroller = useRef<HTMLDivElement>(null);
  const refs = useRef(new Map<string, HTMLElement>());
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const el = refs.current.get(active);
    const box = scroller.current;
    if (!el || !box) {
      setBar(null);
      return;
    }
    const measure = () => setBar({ x: el.offsetLeft, w: el.offsetWidth });
    measure();
    // Keep the chosen tab in view without moving the page vertically.
    const left = el.offsetLeft - 16;
    const right = el.offsetLeft + el.offsetWidth + 16 - box.clientWidth;
    if (left < box.scrollLeft) box.scrollLeft = Math.max(0, left);
    else if (right > box.scrollLeft) box.scrollLeft = right;
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    ro.observe(el);
    return () => ro.disconnect();
  }, [active, items.length]);

  return (
    <Wrapper aria-label={asTabs ? undefined : ariaLabel} className={cn("relative -mx-4 md:mx-0", className)}>
      <div
        ref={scroller}
        role={asTabs ? "tablist" : undefined}
        aria-label={asTabs ? ariaLabel : undefined}
        className="relative flex overflow-x-auto px-4 [scrollbar-width:none] md:px-0 [&::-webkit-scrollbar]:hidden"
      >
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-border" />
        {items.map((item) => {
          const selected = item.key === active;
          const content = (
            <>
              {item.label}
              {item.count !== undefined && item.count > 0 && (
                <span
                  className={cn(
                    "tabular rounded-full text-xs font-semibold",
                    item.countTone === "alert"
                      ? "bg-destructive px-1.5 py-px text-destructive-foreground"
                      : "text-subtle",
                  )}
                >
                  {item.count}
                </span>
              )}
            </>
          );
          const cls = cn(
            "relative inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap px-3.5 text-sm transition-colors duration-[120ms] md:px-4",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            "disabled:pointer-events-none disabled:opacity-50",
            selected ? "font-semibold text-ink" : "text-muted-foreground hover:text-ink",
          );
          const setRef = (el: HTMLElement | null) => {
            if (el) refs.current.set(item.key, el);
            else refs.current.delete(item.key);
          };
          return item.href !== undefined ? (
            <Link
              key={item.key}
              ref={setRef}
              href={item.href}
              aria-current={selected ? "page" : undefined}
              data-testid={item.testId}
              className={cls}
            >
              {content}
            </Link>
          ) : (
            <button
              key={item.key}
              ref={setRef}
              type="button"
              role={asTabs ? "tab" : undefined}
              aria-selected={asTabs ? selected : undefined}
              aria-pressed={asTabs ? undefined : selected}
              data-testid={item.testId}
              disabled={item.disabled}
              onClick={item.onSelect}
              className={cls}
            >
              {content}
            </button>
          );
        })}
        {bar && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 h-0.5 w-[100px] origin-left bg-foreground transition-transform duration-[220ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none forced-colors:bg-[CanvasText]"
            style={{ transform: `translateX(${bar.x}px) scaleX(${bar.w / 100})` }}
          />
        )}
      </div>
    </Wrapper>
  );
}
