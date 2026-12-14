import type { LucideIcon } from "lucide-react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PaletteEntry {
  id: string;
  kind: "page" | "action";
  href: string;
  icon: LucideIcon;
  label: string;
  hint: string;
}

/** One option of the command palette list, with an optional group heading above it. */
export function PaletteRow({
  entry, id, index, active, heading, onHover, onPick,
}: {
  entry: PaletteEntry;
  id: string;
  index: number;
  active: boolean;
  heading: string | null;
  onHover: () => void;
  onPick: () => void;
}) {
  const Icon = entry.icon;
  return (
    <>
      {heading && (
        <li role="presentation" aria-hidden="true" className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground first:pt-1">
          {heading}
        </li>
      )}
      <li
        id={id}
        role="option"
        aria-selected={active}
        data-index={index}
        onMouseMove={onHover}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onPick}
        className={cn(
          "flex min-h-12 cursor-pointer items-center gap-3 rounded-[10px] px-3 transition-colors duration-(--d-touch) ease-d",
          active ? "bg-secondary" : "bg-transparent",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-lg",
            entry.kind === "action" ? "bg-foreground text-background" : "bg-muted text-ink",
          )}
        >
          <Icon size={16} strokeWidth={1.8} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[15px] font-medium text-ink">{entry.label}</span>
          {entry.hint && <span className="truncate text-xs text-muted-foreground">{entry.hint}</span>}
        </span>
        <ArrowRight
          size={16}
          aria-hidden="true"
          className={cn("shrink-0 text-ink transition-[opacity,transform] duration-(--d-touch) ease-d motion-reduce:transition-none", active ? "translate-x-0 opacity-100" : "-translate-x-1 opacity-0")}
        />
      </li>
    </>
  );
}
