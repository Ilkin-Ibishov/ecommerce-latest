import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";

export interface SlidingTab {
  key: string;
  label: string;
  href: string;
}

/**
 * Design D tab row with a sliding ink underline (System board, "Sürətli seçim"): the line moves under
 * the chosen tab, the text stays in place. Each tab is a link, so the choice lives in the address.
 */
export function SlidingTabs({ tabs, active, label, className }: {
  tabs: SlidingTab[];
  active: string;
  label: string;
  className?: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const refs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [line, setLine] = useState<{ x: number; scale: number; ready: boolean; animate: boolean }>({ x: 0, scale: 0, ready: false, animate: false });

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const measure = () => {
      const el = refs.current[active];
      if (!el || row.clientWidth === 0) return;
      setLine((prev) => ({ x: el.offsetLeft, scale: el.offsetWidth / row.clientWidth, ready: true, animate: prev.ready }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [active, tabs.length]);

  return (
    <nav aria-label={label} className={cn("relative", className)}>
      <div ref={rowRef} className="relative flex gap-6 border-b border-border">
        {tabs.map((tab) => {
          const selected = tab.key === active;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              ref={(el: HTMLAnchorElement | null) => { refs.current[tab.key] = el; }}
              aria-current={selected ? "true" : undefined}
              className={cn(
                "relative -mb-px flex h-11 items-center whitespace-nowrap text-[15px] transition-colors duration-[220ms]",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm",
                selected ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute bottom-[-1px] left-0 h-0.5 w-full origin-left rounded-full bg-foreground",
            line.animate && "transition-transform duration-[260ms] ease-(--ease-d) motion-reduce:transition-none",
            line.ready ? "opacity-100" : "opacity-0",
          )}
          style={{ transform: `translateX(${line.x}px) scaleX(${line.scale})` }}
        />
      </div>
    </nav>
  );
}
