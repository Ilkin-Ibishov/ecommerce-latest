import { cn } from "@/lib/utils";

/**
 * Design D loading block: a soft grey shimmer that stands still under reduced motion. Size and
 * shape come from `className`; page skeletons are built from these so they match the real layout.
 */
export function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <span aria-hidden="true" className={cn("d-skeleton block", className)} style={style} />;
}
