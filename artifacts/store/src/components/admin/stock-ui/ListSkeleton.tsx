import { cn } from "@/lib/utils";

/** Skeleton rows for a list: photo square, two text lines, a number. Show it only after 300 ms (useDelayedFlag). */
export function ListSkeleton({ rows = 5, photo = true, className }: { rows?: number; photo?: boolean; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("space-y-4", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          {photo && <span className="d-skeleton size-14 shrink-0 rounded-[10px]" />}
          <span className="flex-1 space-y-2">
            <span className="d-skeleton block h-3.5 w-2/5 rounded" />
            <span className="d-skeleton block h-3 w-1/4 rounded" />
          </span>
          <span className="d-skeleton block h-4 w-16 rounded" />
        </div>
      ))}
    </div>
  );
}
