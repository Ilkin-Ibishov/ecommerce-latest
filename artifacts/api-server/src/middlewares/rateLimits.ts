import rateLimit from "express-rate-limit";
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

// SEC-004: Global rate limit (100 req/min per IP).
// CI only: E2E_DISABLE_GLOBAL_RATELIMIT=1 lifts it, because parallel Playwright workers all reach
// the API from 127.0.0.1 and a 429 surfaces as a wrong UI state (the till shows "Not found").
// NEVER set it in production — same rule as E2E_DISABLE_AUTH_RATELIMIT (this file).
// The lookup has its own larger bucket so searching never blocks a sale; any other spelling of the path stays under the global limit too.
export const TILL_LOOKUP_PATH = "/api/admin/counter/lookup";
export const EVOLUTION_WEBHOOK_PATH = "/api/webhooks/evolution";
export const globalRateLimit = rateLimit({
  skip: (req) =>
    globalRateLimitDisabled ||
    req.path === TILL_LOOKUP_PATH ||
    req.path === EVOLUTION_WEBHOOK_PATH ||
    req.path === `${EVOLUTION_WEBHOOK_PATH}/`,
  windowMs: 60_000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later" },
});

export const evolutionWebhookRateLimit = rateLimit({
  windowMs: 60_000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later" },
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
  message: { error: "Too many requests, please try again later" },
  skip: () => globalRateLimitDisabled,
});

export const tillLookupRateLimit = rateLimit({
  windowMs: 60_000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later" },
  skip: () => globalRateLimitDisabled,
});

// SEC-004: Strict rate limit for auth routes (10 req/min per IP)
export const authRateLimit = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many authentication attempts, please try again later" },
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
  message: { error: "Too many authentication attempts, please try again later" },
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
  message: { error: "Too many order requests, please try again later" },
  skip: () => globalRateLimitDisabled,
});

// SEC-007: Strict rate limit for coupon validation (5 req/min per IP; bypassed in CI via E2E_DISABLE_GLOBAL_RATELIMIT=1)
export const couponValidateRateLimit = rateLimit({
  windowMs: 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many coupon validation attempts, please try again later" },
  skip: () => globalRateLimitDisabled,
});
