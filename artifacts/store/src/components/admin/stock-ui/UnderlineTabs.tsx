import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface UnderlineTab<T extends string> {
  value: T;
  label: ReactNode;
  /** Count after the label; hidden when undefined. */
  count?: number;
  /** Amber count, for "few left" style tabs. */
  warn?: boolean;
}

interface Props<T extends string> {
  tabs: ReadonlyArray<UnderlineTab<T>>;
  value: T;
  onChange: (value: T) => void;
  "aria-label": string;
  className?: string;
}

/**
 * Filter tabs with an ink underline that slides to the selected tab (design D "sliding indicator").
 * Scrolls sideways on a phone; arrow keys, Home and End move between tabs.
 */
export function UnderlineTabs<const T extends string>({ tabs, value, onChange, className, ...aria }: Props<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);
  const index = Math.max(0, tabs.findIndex((tab) => tab.value === value));

  useLayoutEffect(() => {
    const el = refs.current[index];
    if (!el) return;
    setBar({ x: el.offsetLeft, w: el.offsetWidth });
    el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [index, tabs.length]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const last = tabs.length - 1;
    const next =
      event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : -1;
    if (next < 0) return;
    event.preventDefault();
    refs.current[next]?.focus();
    onChange(tabs[next].value);
  };

  return (
    <div
      role="tablist"
      aria-label={aria["aria-label"]}
      className={cn("relative flex overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", className)}
    >
      {tabs.map((tab, i) => {
        const selected = i === index;
        return (
          <button
            key={tab.value}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.value)}
            onKeyDown={onKeyDown}
            className={cn(
              "relative flex min-h-11 flex-none items-center gap-1.5 whitespace-nowrap px-3.5 text-sm transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              selected ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span className={selected ? "font-medium" : undefined}>{tab.label}</span>
            {tab.count !== undefined && (
              <span className={cn("tabular-nums", tab.warn && tab.count > 0 ? "text-warning" : "text-subtle")}>{tab.count}</span>
            )}
          </button>
        );
      })}
      {bar && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left bg-foreground transition-transform duration-[260ms] ease-d motion-reduce:transition-none"
          style={{ transform: `translateX(${bar.x}px) scaleX(${bar.w})` }}
        />
      )}
    </div>
  );
}
