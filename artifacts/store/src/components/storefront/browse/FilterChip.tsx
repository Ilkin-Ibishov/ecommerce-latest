import type { ReactNode } from "react";
import { Link } from "wouter";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Pill look shared by chips: selected = ink fill, others = thin control border (System board). */
export function chipClass(selected: boolean, className?: string): string {
  return cn(
    "d-press inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-medium md:h-10",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
    selected
      ? "bg-foreground text-background"
      : "border border-input bg-background text-foreground hover:border-foreground",
    className,
  );
}

/** A chip that is a link (subcategory, search category, filter option). `count` shows in a quiet colour. */
export function FilterChip({ href, selected = false, count, children, className }: {
  href: string;
  selected?: boolean;
  count?: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link href={href} aria-current={selected ? "page" : undefined} className={chipClass(selected, className)}>
      {children}
      {count !== undefined && (
        <span className={cn("tabular-nums", selected ? "text-background/70" : "text-subtle")}>{count}</span>
      )}
    </Link>
  );
}

/** An applied filter: ink pill with a cross; pressing it removes the filter. Pops in when added. */
export function RemovableChip({ label, removeLabel, href, onRemove }: {
  label: string;
  removeLabel: string;
  href?: string;
  onRemove?: () => void;
}) {
  const cls = cn(chipClass(true), "d-pop h-9 gap-1 pl-3.5 pr-2.5 text-[13px] md:h-9");
  const body = (<>{label}<X size={14} aria-hidden /></>);
  if (href) return <Link href={href} aria-label={removeLabel} className={cls}>{body}</Link>;
  return <button type="button" onClick={onRemove} aria-label={removeLabel} className={cls}>{body}</button>;
}
