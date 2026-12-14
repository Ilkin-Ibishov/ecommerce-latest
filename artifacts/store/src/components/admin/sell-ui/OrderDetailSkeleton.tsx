import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { Skeleton } from "@/components/ui/skeleton";

/** The order page's shape while it loads; it appears only after 300 ms, so a quick load does not flash. */
export function OrderDetailSkeleton({ label }: { label: string }) {
  const show = useDelayedFlag(true);
  return (
    <div role="status" aria-label={label} className="space-y-6">
      <span className="sr-only">{label}</span>
      {show && (
        <div aria-hidden="true" className="d-fade space-y-6">
          <div className="space-y-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-8 w-64 max-w-full" />
          </div>
          <Skeleton className="h-16 w-full rounded-2xl" />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <Skeleton className="h-72 rounded-2xl" />
            <Skeleton className="h-56 rounded-2xl" />
          </div>
        </div>
      )}
    </div>
  );
}
