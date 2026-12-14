import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils"

/** Card-shaped placeholder: 4:5 photo and three text lines, no border (design D cards have none). */
function ProductSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="aspect-[4/5] rounded-xl" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-3 w-2/5 rounded-md" />
        <Skeleton className="h-3.5 w-4/5 rounded-md" />
        <Skeleton className="h-4 w-1/3 rounded-md" />
      </div>
    </div>
  );
}

export function ProductSkeletonGrid({
  count = 8,
  className = "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4",
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div aria-hidden className={cn("grid gap-x-3 gap-y-7 md:gap-x-5 md:gap-y-9", className)}>
      {Array.from({ length: count }, (_, i) => (
        <ProductSkeleton key={i} />
      ))}
    </div>
  );
}

export default ProductSkeleton;
