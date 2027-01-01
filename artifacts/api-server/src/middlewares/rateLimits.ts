import { createHash } from "node:crypto";
import type { Request } from "express";
import rateLimit, { type Options } from "express-rate-limit";
import { logger } from "../lib/logger";
import { normalizePhone } from "../lib/otp";
import { config } from "../lib/config";

/**
 * Test-only bypass for the auth rate limiter.
 *
 * The `api-integration` CI job drives ~12 login-using suites from a single IP
 * with test shuffling on, so it legitimately exceeds the 10 req/min auth cap
 * and trips a 429 (window 60s > vitest 30s timeout, so retry can't recover).
 *
 * This bypass activates ONLY when `E2E_DISABLE_AUTH_RATELIMIT === "1"`, which is
 * set exclusively in the CI "Start API server" step. It MUST NOT be set in any
 * production environment (Railway), or the SEC-004 protection is off.
 */
const authRateLimitDisabled = config.e2eDisableAuthRateLimit;
const globalRateLimitDisabled = config.e2eDisableGlobalRateLimit;

// SEC-004 / #702: general API limits. One shop Wi-Fi (owner, seller, till) or a mobile operator's shared address can
// carry many people, so a single 100/min per-IP bucket blanked whole pages (pilot audit P1-8). Now:
//  - a signed-in request (bearer token) has its own bucket, so staff on one Wi-Fi do not share one;
//  - a request with no token shares the per-IP bucket, larger so many shoppers behind one address still fit;
//  - every request also counts toward a per-IP ceiling, so random fake tokens cannot get past the IP limit;
//  - the shop bootstrap reads that the Cloudflare Worker makes (all from Cloudflare's few addresses) have their own.
// CI only: E2E_DISABLE_GLOBAL_RATELIMIT=1 lifts them, because parallel Playwright workers all reach the API from
// 127.0.0.1 and a 429 surfaces as a wrong UI state (the till shows "Not found").
// NEVER set it in production — same rule as E2E_DISABLE_AUTH_RATELIMIT (this file).
// The till lookup has its own larger bucket so searching never blocks a sale; any other spelling of the path stays under the global limit too.
export const TILL_LOOKUP_PATH = "/api/admin/counter/lookup";
export const EVOLUTION_WEBHOOK_PATH = "/api/webhooks/evolution";
export const SENTRY_TUNNEL_PATH = "/api/sentry-tunnel";
export const SIGNED_IN_MAX = 300;
export const ANON_IP_MAX = 600;
export const IP_CEILING_MAX = 900;
export const EDGE_READ_MAX = 1200;

const EDGE_READ_EXACT = new Set(["/api/public/store-by-host"]);
const EDGE_READ_PREFIXES = ["/api/public/seo/", "/api/public/pwa/"];

/** GET reads that the storefront Worker also makes server-side, from Cloudflare's shared addresses. */
export function isEdgeRead(req: Request): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  return EDGE_READ_EXACT.has(req.path) || EDGE_READ_PREFIXES.some((p) => req.path.startsWith(p));
}

function bearerKey(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth !== "string" || !auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  // "Bearer undefined" and other short junk count as no token.
  if (token.length < 40) return null;
  return `tok:${createHash("sha256").update(token).digest("base64url").slice(0, 22)}`;
}

/**
 * The one 429 answer for every limiter here: a log line (shipped to Sentry Logs at warn), the limiter's
 * message and `code: "rate_limited"`. `Retry-After` is set by express-rate-limit (standardHeaders).
 */
function rateLimited(limiter: string, error: string): Options["handler"] {
  return (req, res, _next, options) => {
    const store = req.headers["x-store-id"];
    logger.warn(
      { limiter, method: req.method, path: req.path, store_id: typeof store === "string" ? store : undefined },
      "rate limit hit",
    );
    // send, as the default handler does (an object answers JSON).
    res.status(options.statusCode).send({ error, code: "rate_limited" });
  };
}

const TOO_MANY = "Too many requests, please try again later";
const skipGeneral = (req: Request) =>
  globalRateLimitDisabled ||
  req.path === TILL_LOOKUP_PATH ||
  req.path === EVOLUTION_WEBHOOK_PATH ||
  req.path === `${EVOLUTION_WEBHOOK_PATH}/` ||
  req.path === SENTRY_TUNNEL_PATH ||
  isEdgeRead(req);

export const globalRateLimit = rateLimit({
  skip: skipGeneral,
  windowMs: 60_000,
  limit: (req) => (bearerKey(req) ? SIGNED_IN_MAX : ANON_IP_MAX),
  keyGenerator: (req) => bearerKey(req) ?? `ip:${req.ip}`,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimited("global", TOO_MANY),
});

export const evolutionWebhookRateLimit = rateLimit({
  windowMs: 60_000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimited("evolution_webhook", TOO_MANY),
  skip: () => globalRateLimitDisabled,
});

export const sentryTunnelRateLimit = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimited("sentry_tunnel", TOO_MANY),
  skip: () => globalRateLimitDisabled,
});

export const whatsappConnectRateLimit = rateLimit({
  windowMs: 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const storeId = (req as { storeId?: string; store?: { id?: string } }).storeId
      ?? (req as { store?: { id?: string } }).store?.id
      ?? req.ip
      ?? "unknown";
    return `whatsapp-connect:${storeId}`;
  },
  handler: rateLimited("whatsapp_connect", TOO_MANY),
  skip: () => globalRateLimitDisabled,
});

export const ipCeilingRateLimit = rateLimit({
  skip: skipGeneral,
  windowMs: 60_000,
  limit: IP_CEILING_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimited("ip_ceiling", TOO_MANY),
});

export const edgeReadRateLimit = rateLimit({
  skip: (req) => globalRateLimitDisabled || !isEdgeRead(req),
  windowMs: 60_000,
  limit: EDGE_READ_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimited("edge_read", TOO_MANY),
});

/** Mount order in app.ts: the till lookup bucket first (on its path), then these. */
export const apiRateLimits = [edgeReadRateLimit, ipCeilingRateLimit, globalRateLimit];
export const tillLookupRateLimit = rateLimit({
  windowMs: 60_000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimited("till_lookup", TOO_MANY),
  skip: () => globalRateLimitDisabled,
});

// SEC-004: Strict rate limit for auth routes (10 req/min per IP)
export const authRateLimit = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimited("auth", "Too many authentication attempts, please try again later"),
  skip: () => authRateLimitDisabled,
});

// API-009: Per-phone rate limit next to per-IP limiter so rotating IPs cannot brute-force one phone
export const authPhoneRateLimit = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const raw =
      req.body && typeof req.body === "object" && typeof req.body.phone === "string"
        ? req.body.phone
        : "";
    const storeId = (req as { store?: { id?: string } }).store?.id;
    const scope = storeId ? `store:${storeId}` : "platform";
    return `${scope}:phone:${normalizePhone(raw)}`;
  },
  handler: rateLimited("auth_phone", "Too many authentication attempts, please try again later"),
  skip: (req) =>
    authRateLimitDisabled ||
    !(req.body && typeof req.body === "object" && typeof req.body.phone === "string" && req.body.phone.trim()),
});

// SEC-004: Rate limit for order creation (10 req/min per IP; bypassed in CI via E2E_DISABLE_GLOBAL_RATELIMIT=1)
export const orderRateLimit = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimited("order", "Too many order requests, please try again later"),
  skip: () => globalRateLimitDisabled,
});

// SEC-007: Strict rate limit for coupon validation (5 req/min per IP; bypassed in CI via E2E_DISABLE_GLOBAL_RATELIMIT=1)
export const couponValidateRateLimit = rateLimit({
  windowMs: 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimited("coupon_validate", "Too many coupon validation attempts, please try again later"),
  skip: () => globalRateLimitDisabled,
});
