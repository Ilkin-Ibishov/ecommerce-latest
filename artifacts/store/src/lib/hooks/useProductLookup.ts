import type { CounterLookupItem } from "@workspace/api-client-react";
import { lookupProducts, type LookupAnswer } from "@/lib/product-lookup";
import { useTypeahead } from "./useTypeahead";

export type { LookupMiss } from "./useTypeahead";

const searchProducts = (q: string): Promise<LookupAnswer> => lookupProducts({ q });
const itemsOf = (answer: LookupAnswer): CounterLookupItem[] => answer.items;

/**
 * Product matches while a person types. Every product search box of the admin uses this one, so they all wait, find
 * and fail the same way (the waiting and dropping of late answers live in `useTypeahead`).
 */
export function useProductLookup(enabled = true) {
  return useTypeahead(searchProducts, itemsOf, { enabled });
}
