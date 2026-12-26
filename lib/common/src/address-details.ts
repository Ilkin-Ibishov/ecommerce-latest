/** Structured address detail fields shared by API and storefront (#500). */
export const ADDRESS_DETAIL_KEYS = ["building", "entrance", "floor", "apartment", "landmark"] as const;
export type AddressDetailKey = (typeof ADDRESS_DETAIL_KEYS)[number];
export const ADDRESS_DETAIL_MAX = 100;
