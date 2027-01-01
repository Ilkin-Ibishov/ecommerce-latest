/**
 * Small pure helpers shared by the storefront and the Express API server. No I/O, no dependencies.
 */
export { ADDRESS_DETAIL_KEYS, ADDRESS_DETAIL_MAX, type AddressDetailKey } from "./address-details";
export {
  SHOP_TIMEZONE,
  SHOP_UTC_OFFSET_MINUTES,
  addCalendarDays,
  bakuDayEnd,
  bakuDayStart,
  bakuNow,
  bakuTodayIso,
  bakuWeek,
} from "./baku-time";
export { isSafeBannerUrl, LOCALE_PREFIX_RE, hasLocalePrefix } from "./banner-url";
export { CMS_ALLOWED_TAGS, CMS_ALLOWED_ATTRIBUTES, CMS_ALLOWED_SCHEMES } from "./cms-html";
export { dateOnlyToBakuEndOfDayIso } from "./coupon-expiry";
export { AZ_BOUNDS, isInAzerbaijan, roundCoord, type GeoPoint } from "./geo";
export {
  AZ_MOBILE_PREFIXES,
  formatAzPhoneInput,
  isAzMobile,
  isValidTypedPhone,
  normalizeAzPhone,
  validateAzPhone,
} from "./phone";
export { escapeIlike, quotePostgrestValue, uuidPrefixOrClause, uuidPrefixRange } from "./postgrest";
export { DEFAULT_STORE_ID } from "./store-id";
export { orderLabel, orderNo, parseOrderNumberSearch, type OrderLike } from "./order-label";
export { buildOrderSearchOrFilter, UUID_RE } from "./order-search";
export {
  ORDER_STATUSES,
  ORDER_STATUS_TRANSITIONS,
  DISPATCH_STATUSES,
  RESTOCK_STATUSES,
  isOrderStatus,
  getAllowedNextStatuses,
  isOrderStatusTransitionAllowed,
  type OrderStatus,
  type OrderTransitionContext,
} from "./order-status";
export { PERMISSIONS, isPermission, type Permission } from "./permissions";
export { MANAGE_ORDER_STATUSES, expressionKeys, permits, type PermissionContext } from "./permission-expression";
