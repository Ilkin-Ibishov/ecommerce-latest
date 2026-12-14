import { Skeleton } from "@/components/ui/skeleton";
/** Page skeleton for order tracking: hero card, timeline card and details card (Design D shimmer). */
export function OrderTrackSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3 px-4 py-6 sm:gap-4 sm:px-6 sm:py-10" aria-hidden="true">
      <div className="flex flex-col gap-3 rounded-2xl bg-background p-6 sm:p-8">
        <Skeleton className="size-12 rounded-full" />
        <Skeleton className="h-8 w-2/3 rounded-md" />
        <Skeleton className="h-4 w-1/2 rounded-md" />
        <div className="flex gap-2 pt-1">
          <Skeleton className="h-8 w-28 rounded-full" />
          <Skeleton className="h-8 w-40 rounded-full" />
        </div>
      </div>
      <div className="flex flex-col gap-5 rounded-2xl bg-background p-6 sm:p-8">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-3.5">
            <Skeleton className="size-[18px] rounded-full" />
            <Skeleton className="h-4 w-1/3 rounded-md" />
          </div>
        ))}
      </div>
      <Skeleton className="h-40 rounded-2xl" />
    </div>
  );
}
