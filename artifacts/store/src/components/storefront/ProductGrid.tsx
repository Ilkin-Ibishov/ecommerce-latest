import type { CSSProperties } from "react";
import ProductCard from "@/components/storefront/ProductCard";
import { ProductSkeletonGrid } from "@/components/storefront/ProductSkeleton";
import { cn } from "@/lib/utils";

/** Shape consumed by the storefront product grid (maps onto ProductCard props). */
export interface ProductCardData {
  id: string;
  slug: string;
  title: string;
  price: number;
  original_price?: number | null;
  image?: string | null;
  is_on_sale?: boolean;
  is_deal_of_day?: boolean;
  stock?: number | null;
  availableStock?: number | null;
  available_quantity?: number | null;
  brand?: string | null;
  rating?: number | null;
  ratingCount?: number;
  variantCount?: number | null;
  fromPrice?: number | null;
}

export interface ProductGridProps {
  products: ProductCardData[];
  loading: boolean;
  locale: string;
  headingLevel?: 2 | 3;
  /** Widest column count: 4 for full-width pages, 3 beside the desktop filter column. */
  columns?: 3 | 4;
}

/** Design D grid: 2 columns on phone, 3 on tablet, 4 (or 3 beside filters) on desktop; spacing, no borders. */
export function gridColumns(columns: 3 | 4 = 4): string {
  return cn(
    "grid grid-cols-2 gap-x-3 gap-y-7 md:grid-cols-3 md:gap-x-5 md:gap-y-9",
    columns === 4 && "lg:grid-cols-4",
  );
}

/**
 * Renders the storefront product grid. While `loading`, routes through `ProductSkeletonGrid`.
 * Cards rise in one after another, 40 ms apart (Motion board), and stay still under reduced motion.
 */
export function ProductGrid({ products, loading, locale, headingLevel, columns = 4 }: ProductGridProps) {
  if (loading) {
    return <ProductSkeletonGrid className={gridColumns(columns)} />;
  }

  return (
    <div className={gridColumns(columns)}>
      {products.map((product, i) => (
        <div key={product.id} className="min-w-0" style={{ "--i": Math.min(i, 11) } as CSSProperties}>
          <ProductCard
            productId={product.id}
            slug={product.slug}
            title={product.title}
            price={product.price}
            originalPrice={product.original_price}
            image={product.image ?? null}
            isOnSale={product.is_on_sale}
            isDealOfDay={product.is_deal_of_day}
            stock={product.stock}
            availableStock={product.availableStock}
            available_quantity={product.available_quantity}
            brand={product.brand}
            rating={product.rating}
            ratingCount={product.ratingCount}
            variantCount={product.variantCount}
            fromPrice={product.fromPrice}
            locale={locale}
            headingLevel={headingLevel}
          />
        </div>
      ))}
    </div>
  );
}

export default ProductGrid;
