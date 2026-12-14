import { Shimmer } from "@/components/ui/shimmer"

function ProductSkeleton() {
  return (
    // Matches the D product card: 4:5 image with radius 12, no border, name and price under it.
    <div className="flex flex-col gap-3">
      <Shimmer className="aspect-[4/5] rounded-xl" />
      <div className="space-y-2 px-0.5">
        <Shimmer className="h-3.5 rounded-md" />
        <Shimmer className="h-3.5 w-3/5 rounded-md" />
        <Shimmer className="h-4 w-2/5 rounded-md" />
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
    <div className={`grid ${className} gap-x-3 gap-y-6 md:gap-x-5 md:gap-y-8`}>
      {Array.from({ length: count }, (_, i) => (
        <ProductSkeleton key={i} />
      ))}
    </div>
  );
}

export default ProductSkeleton;
