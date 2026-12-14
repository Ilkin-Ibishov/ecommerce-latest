import { cn } from "@/lib/utils";

/** Design D loading block: a soft shimmer (still when the user asks for reduced motion). */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={cn("d-skeleton rounded-md", className)} />;
}
