/**
 * Small pure helpers shared by the storefront and the Express API server. No I/O, no dependencies.
 */
export { addCalendarDays, bakuNow, bakuTodayIso } from "./baku-time";
export { isSafeBannerUrl, LOCALE_PREFIX_RE, hasLocalePrefix } from "./banner-url";
export { CMS_ALLOWED_TAGS, CMS_ALLOWED_ATTRIBUTES, CMS_ALLOWED_SCHEMES } from "./cms-html";
export { dateOnlyToBakuEndOfDayIso } from "./coupon-expiry";
export { escapeIlike, quotePostgrestValue } from "./postgrest";
export { DEFAULT_STORE_ID } from "./store-id";
export { orderLabel, orderNo, parseOrderNumberSearch, type OrderLike } from "./order-label";
export { PERMISSIONS, isPermission, type Permission } from "./permissions";
export { MANAGE_ORDER_STATUSES, expressionKeys, permits, type PermissionContext } from "./permission-expression";
