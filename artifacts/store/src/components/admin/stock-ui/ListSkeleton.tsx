import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

/** Skeleton rows for a list: photo square, two text lines, a number. Show it only after 300 ms (useDelayedFlag). */
export function ListSkeleton({ rows = 5, photo = true, className }: { rows?: number; photo?: boolean; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("space-y-4", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          {photo && <Skeleton className="size-14 shrink-0 rounded-[10px]" />}
          <span className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5 rounded" />
            <Skeleton className="h-3 w-1/4 rounded" />
          </span>
          <Skeleton className="h-4 w-16 rounded" />
        </div>
      ))}
    </div>
  );
}
