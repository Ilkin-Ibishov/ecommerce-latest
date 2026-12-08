import { Shimmer } from "@/components/ui/shimmer";
import { ProductSkeletonGrid } from "@/components/storefront/ProductSkeleton";

/** Layout-matched placeholder for the home page while data loads (keeps CLS low). */
export default function HomeSkeleton() {
  return (
    <div className="container mx-auto px-3 sm:px-4 py-4 sm:py-8 space-y-8 sm:space-y-12" aria-busy="true">
      <Shimmer className="h-56 sm:h-72 md:h-96 rounded-2xl" />
      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => (
          <Shimmer key={i} className="h-16 rounded-xl" />
        ))}
      </div>
      <ProductSkeletonGrid count={8} className="grid-cols-2 sm:grid-cols-3 md:grid-cols-4" />
    </div>
  );
}
