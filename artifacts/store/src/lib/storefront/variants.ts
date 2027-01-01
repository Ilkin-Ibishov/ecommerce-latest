/**
 * Pure storefront variant helpers (#754 Phase 3).
 * Never reads `on_hand`; availability comes strictly from `product_variant_public_availability`.
 */

export interface StorefrontOptionValue { id: string; value: string; sort_order: number }
export interface StorefrontOptionType { id: string; name: string; sort_order: number; values: StorefrontOptionValue[] }

export interface StorefrontVariant {
  id: string;
  sku: string | null;
  price: number;
  is_default: boolean;
  sort_order: number;
  track_stock: boolean;
  available_quantity: number | null;
  /** Map of `option_type_id` -> `option_value_id`. */
  option_map: Record<string, string>;
  /** Ordered option value labels (e.g. `["30 sm", "Qəhvəyi"]`). */
  option_labels: string[];
}

export interface RawAvailabilityRow {
  variant_id?: string | null;
  available_quantity?: number | string | null;
}

/**
 * #765: the id of the one option a product gets when it has two or more active variants but none of them has option
 * values (allowed in admin, and older data). Its name is empty; VariantSelector shows "Variant" in its place.
 */
export const VARIANT_PICK_TYPE = "__variant";

export function extractStorefrontVariants(
  product: Record<string, unknown>,
  availRows: ReadonlyArray<RawAvailabilityRow> = [],
  opts: { availabilityPending?: boolean } = {},
): { optionTypes: StorefrontOptionType[]; variants: StorefrontVariant[] } {
  const availByVariant = new Map<string, number | null>();
  for (const row of availRows) {
    if (!row.variant_id) continue;
    availByVariant.set(
      row.variant_id,
      row.available_quantity === null || row.available_quantity === undefined ? null : Number(row.available_quantity),
    );
  }

  const rawTypes = Array.isArray(product.product_option_types) ? product.product_option_types : [];
  const optionTypes: StorefrontOptionType[] = rawTypes
    .map((raw) => {
      const ot = raw as { id: string; name: string; sort_order?: number; product_option_values?: Array<{ id: string; value: string; sort_order?: number }> };
      const vals = Array.isArray(ot.product_option_values) ? ot.product_option_values : [];
      return {
        id: ot.id,
        name: ot.name,
        sort_order: ot.sort_order ?? 0,
        values: [...vals]
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.value.localeCompare(b.value))
          .map((v) => ({ id: v.id, value: v.value, sort_order: v.sort_order ?? 0 })),
      };
    })
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

  const valueToType = new Map<string, { typeId: string; typeOrder: number; typeName: string; value: string }>();
  for (const ot of optionTypes) {
    for (const v of ot.values) {
      valueToType.set(v.id, { typeId: ot.id, typeOrder: ot.sort_order, typeName: ot.name, value: v.value });
    }
  }

  const rawVariants = Array.isArray(product.product_variants) ? product.product_variants : [];
  const activeRawVariants = rawVariants.filter((raw) => !(raw as { archived_at?: string | null }).archived_at);

  // Only option types that at least one active variant has a value for take part in selection and matching.
  // An orphan type (no values, or unused by active variants) would otherwise make every combination unmatchable.
  const usedTypeIds = new Set<string>();
  for (const raw of activeRawVariants) {
    const vos = (raw as { variant_option_values?: Array<{ option_value_id: string }> }).variant_option_values;
    for (const vo of Array.isArray(vos) ? vos : []) {
      const typeId = valueToType.get(vo.option_value_id)?.typeId;
      if (typeId) usedTypeIds.add(typeId);
    }
  }
  const shownOptionTypes = optionTypes.filter((ot) => usedTypeIds.has(ot.id));

  const variants: StorefrontVariant[] = activeRawVariants
    .map((raw) => {
      const v = raw as {
        id: string;
        sku?: string | null;
        price?: number | string;
        is_default?: boolean;
        sort_order?: number;
        track_stock?: boolean;
        variant_option_values?: Array<{ option_value_id: string }>;
      };
      const option_map: Record<string, string> = {};
      const ordered: Array<{ order: number; name: string; value: string }> = [];
      for (const vo of Array.isArray(v.variant_option_values) ? v.variant_option_values : []) {
        const meta = valueToType.get(vo.option_value_id);
        if (!meta) continue;
        option_map[meta.typeId] = vo.option_value_id;
        ordered.push({ order: meta.typeOrder, name: meta.typeName, value: meta.value });
      }
      // M8: deterministic tie-break by option type name when sort_order collides.
      ordered.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
      const trackStock = v.track_stock !== false;
      // H2: only untracked services are unlimited (null). After loading, missing tracked availability fails closed to 0.
      const avail = !trackStock
        ? null
        : availByVariant.has(v.id)
          ? availByVariant.get(v.id)!
          : (opts.availabilityPending ? null : 0);
      return {
        id: v.id,
        sku: v.sku ?? null,
        price: Number(v.price ?? product.price ?? 0),
        is_default: Boolean(v.is_default),
        sort_order: v.sort_order ?? 0,
        track_stock: trackStock,
        available_quantity: avail,
        option_map,
        option_labels: ordered.map((x) => x.value),
      };
    })
    .sort((a, b) => (a.is_default === b.is_default ? a.sort_order - b.sort_order : a.is_default ? -1 : 1));

  // #765: two or more active variants without options would show no choice at all; offer them by SKU and price.
  if (shownOptionTypes.length === 0 && variants.length >= 2) {
    const values = variants.map((v, i) => ({ id: v.id, value: v.sku?.trim() || String(i + 1), sort_order: i }));
    const picked = variants.map((v, i) => ({ ...v, option_map: { [VARIANT_PICK_TYPE]: v.id }, option_labels: [values[i].value] }));
    return { optionTypes: [{ id: VARIANT_PICK_TYPE, name: "", sort_order: 0, values }], variants: picked };
  }

  return { optionTypes: shownOptionTypes, variants };
}

/** True when the active price is the product's own price (no variant chosen, or the variant priced at product.price). Discounts apply only then. */
export function isBasePriceSelection(
  selectedVariant: Pick<StorefrontVariant, "price"> | null | undefined,
  productPrice: number | string,
): boolean {
  return !selectedVariant || selectedVariant.price === Number(productPrice);
}

export function formatVariantLabel(variant: Pick<StorefrontVariant, "option_labels"> | null | undefined): string {
  return variant ? variant.option_labels.filter(Boolean).join(" · ") : "";
}

export function initialSelectedOptions(
  variants: ReadonlyArray<StorefrontVariant>,
  optionTypes: ReadonlyArray<StorefrontOptionType>,
  preferredVariantId?: string | null,
): Record<string, string> {
  if (optionTypes.length === 0 || variants.length === 0) return {};
  const preferred = preferredVariantId ? variants.find((v) => v.id === preferredVariantId) : undefined;
  const fallback = variants.find((v) => v.is_default && (v.available_quantity === null || v.available_quantity > 0))
    ?? variants.find((v) => v.available_quantity === null || v.available_quantity > 0)
    ?? variants.find((v) => v.is_default)
    ?? variants[0];
  const chosen = preferred ?? fallback;
  return chosen ? { ...chosen.option_map } : {};
}

export function findMatchingVariant(
  variants: ReadonlyArray<StorefrontVariant>,
  optionTypes: ReadonlyArray<StorefrontOptionType>,
  selected: Readonly<Record<string, string>>,
): StorefrontVariant | null {
  if (variants.length === 0) return null;
  if (optionTypes.length === 0) return variants.find((v) => v.is_default) ?? variants[0] ?? null;
  if (optionTypes.some((ot) => !selected[ot.id])) return null;
  return variants.find((v) => optionTypes.every((ot) => v.option_map[ot.id] === selected[ot.id])) ?? null;
}

/** Returns true if selecting `valueId` for `typeId` (with other current picks) yields an in-stock variant. */
export function isOptionValueInStock(
  variants: ReadonlyArray<StorefrontVariant>,
  optionTypes: ReadonlyArray<StorefrontOptionType>,
  selected: Readonly<Record<string, string>>,
  typeId: string,
  valueId: string,
): boolean {
  const candidate = { ...selected, [typeId]: valueId };
  return variants.some((v) => {
    if (v.option_map[typeId] !== valueId) return false;
    const matchesOthers = optionTypes.every((ot) => ot.id === typeId || !candidate[ot.id] || v.option_map[ot.id] === candidate[ot.id]);
    return matchesOthers && (v.available_quantity === null || v.available_quantity > 0);
  });
}

/**
 * Shows the selected variant's dedicated images first, followed by shared (`variant_id == null`) images.
 * Falls back to all product images if the selected variant matches nothing.
 */
export function filterVariantImages<T extends { variant_id?: string | null; sort_order?: number }>(
  images: ReadonlyArray<T>,
  selectedVariantId: string | null | undefined,
): T[] {
  const sorted = [...images].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  if (!selectedVariantId) return sorted;
  const dedicated = sorted.filter((img) => img.variant_id === selectedVariantId);
  if (dedicated.length === 0) {
    const shared = sorted.filter((img) => !img.variant_id);
    return shared.length > 0 ? shared : sorted;
  }
  const shared = sorted.filter((img) => !img.variant_id);
  return [...dedicated, ...shared];
}
