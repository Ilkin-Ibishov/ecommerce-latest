import { useEffect, useMemo, useRef, useState } from "react";
import { useSearch } from "wouter";
import {
  extractStorefrontVariants,
  findMatchingVariant,
  formatVariantLabel,
  initialSelectedOptions,
} from "@/lib/storefront/variants";

/**
 * Manages selected variant option state for a storefront product page (#754).
 * Prevents render loops on option-less products (C1), re-picks an in-stock variant
 * once availability finishes loading unless the user clicked a chip (H1), and reacts
 * to `?variant=` changes on the same product slug (M2).
 */
export function useProductVariant(product: Record<string, unknown>, availabilityPending: boolean) {
  const search = useSearch();
  const productId = String(product.id ?? "");
  const urlVariant = useMemo(() => new URLSearchParams(search).get("variant"), [search]);
  const availRows = useMemo(
    () => (Array.isArray(product._availabilityRows) ? product._availabilityRows : []),
    [product._availabilityRows],
  );
  const { optionTypes, variants } = useMemo(
    () => extractStorefrontVariants(product, availRows, { availabilityPending }),
    [product, availRows, availabilityPending],
  );

  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const userPickedRef = useRef(false);
  const lastProductRef = useRef<string>("");
  const lastUrlVariantRef = useRef<string | null>(null);
  const lastPendingRef = useRef<boolean>(availabilityPending);

  useEffect(() => {
    if (optionTypes.length === 0 || variants.length === 0) {
      lastProductRef.current = productId;
      lastUrlVariantRef.current = urlVariant;
      lastPendingRef.current = availabilityPending;
      userPickedRef.current = false;
      setSelectedOptions((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }

    const productChanged = lastProductRef.current !== productId;
    const urlChanged = lastUrlVariantRef.current !== urlVariant;
    const availJustResolved = lastPendingRef.current && !availabilityPending;

    if (productChanged || urlChanged) {
      userPickedRef.current = Boolean(urlVariant);
      lastProductRef.current = productId;
      lastUrlVariantRef.current = urlVariant;
      lastPendingRef.current = availabilityPending;
      setSelectedOptions(initialSelectedOptions(variants, optionTypes, urlVariant));
      return;
    }

    if (availJustResolved) {
      if (!userPickedRef.current) {
        setSelectedOptions(initialSelectedOptions(variants, optionTypes, urlVariant));
      }
    }
    lastPendingRef.current = availabilityPending;
  }, [availabilityPending, optionTypes, productId, urlVariant, variants]);

  const selectOption = (typeId: string, valueId: string) => {
    userPickedRef.current = true;
    setSelectedOptions((prev) => ({ ...prev, [typeId]: valueId }));
  };

  const selectedVariant = useMemo(
    () => findMatchingVariant(variants, optionTypes, selectedOptions),
    [variants, optionTypes, selectedOptions],
  );

  // Share-ability: reflect a customer's own pick in `?variant=` without adding a history entry.
  useEffect(() => {
    if (!userPickedRef.current || !selectedVariant || selectedVariant.id === urlVariant) return;
    const url = new URL(window.location.href);
    url.searchParams.set("variant", selectedVariant.id);
    window.history.replaceState(window.history.state, "", url.toString());
  }, [selectedVariant, urlVariant]);

  return {
    optionTypes,
    variants,
    hasOptions: optionTypes.length > 0,
    selectedOptions,
    selectedVariant,
    variantLabel: formatVariantLabel(selectedVariant),
    selectOption,
  };
}
