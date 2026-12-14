import { Shimmer } from "@/components/ui/shimmer";
import { ProductSkeletonGrid } from "@/components/storefront/ProductSkeleton";
import { STORE_CONTAINER } from "@/components/storefront/header/header-styles";
import { cn } from "@/lib/utils";

/** Layout-matched placeholder for the home page while data loads (keeps CLS low). */
export default function HomeSkeleton() {
  return (
    <div className={cn(STORE_CONTAINER, "flex flex-col gap-14 pb-16 md:gap-20 lg:gap-[88px]")} aria-busy="true">
      <div className="grid gap-6 pt-2 md:gap-8 md:pt-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-end lg:gap-10 lg:pt-10">
        <div className="order-2 flex flex-col gap-5 lg:order-1 lg:pb-6">
          <Shimmer className="h-10 w-4/5 rounded-[10px] lg:h-14" />
          <Shimmer className="h-10 w-3/5 rounded-[10px] lg:h-14" />
          <Shimmer className="h-5 w-full max-w-[25rem] rounded-md" />
          <Shimmer className="h-[52px] w-44 rounded-[10px]" />
        </div>
        <Shimmer className="order-1 aspect-[4/3] rounded-xl sm:aspect-[16/9] lg:order-2 lg:aspect-auto lg:h-[560px]" />
      </div>
      <div className="flex gap-3 overflow-hidden md:grid md:grid-cols-4 md:gap-4 lg:grid-cols-6">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className={cn("flex w-[38%] shrink-0 flex-col gap-2.5 md:w-auto", i >= 4 && "md:hidden lg:flex")}>
            <Shimmer className="aspect-square rounded-xl" />
            <Shimmer className="h-4 w-2/3 rounded-md" />
          </div>
        ))}
      </div>
      <ProductSkeletonGrid count={8} className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" />
    </div>
  );
}
