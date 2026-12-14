import type { ReactNode } from "react";
import { Link } from "wouter";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SectionNavItem<T extends string> {
  value: T;
  label: ReactNode;
  /** One short line under the label, shown in the phone list. */
  hint?: ReactNode;
}

interface Props<T extends string> {
  items: ReadonlyArray<SectionNavItem<T>>;
  /** Other screens that belong to settings (staff, plan): shown as links after the sections. */
  links?: ReadonlyArray<{ href: string; label: ReactNode; hint?: ReactNode }>;
  value: T;
  onSelect: (value: T) => void;
  "aria-label": string;
  className?: string;
}

const row =
  "group flex w-full items-center justify-between gap-3 text-left transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Settings sections. Desktop (lg+): a quiet vertical nav, the open section on a grey fill.
 * Phone and tablet: a list of rows with a chevron; picking one opens that section.
 */
export function SectionNav<const T extends string>({ items, links = [], value, onSelect, className, ...aria }: Props<T>) {
  return (
    <nav aria-label={aria["aria-label"]} className={cn("w-full", className)}>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card lg:divide-y-0 lg:rounded-none lg:border-0 lg:bg-transparent">
        {items.map((item) => {
          const active = item.value === value;
          return (
            <li key={item.value}>
              <button
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onSelect(item.value)}
                className={cn(
                  row,
                  "min-h-14 px-4 py-3 hover:bg-muted lg:min-h-11 lg:rounded-[10px] lg:px-3 lg:py-0",
                  active && "lg:bg-secondary lg:font-medium",
                )}
              >
                <span className="min-w-0">
                  <span className="block text-[15px] text-foreground lg:text-sm">{item.label}</span>
                  {item.hint && <span className="mt-0.5 block text-[13px] text-muted-foreground lg:hidden">{item.hint}</span>}
                </span>
                <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-subtle transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none lg:hidden" />
              </button>
            </li>
          );
        })}
        {links.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              className={cn(row, "min-h-14 px-4 py-3 hover:bg-muted lg:min-h-11 lg:rounded-[10px] lg:px-3 lg:py-0")}
            >
              <span className="min-w-0">
                <span className="block text-[15px] text-foreground lg:text-sm">{link.label}</span>
                {link.hint && <span className="mt-0.5 block text-[13px] text-muted-foreground lg:hidden">{link.hint}</span>}
              </span>
              <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-subtle transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
