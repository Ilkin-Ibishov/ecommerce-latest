import rateLimit from "express-rate-limit";
import { isBypassPhone, normalizePhone } from "../lib/otp";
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
 * production environment (Vercel / Railway), or the SEC-004 protection is off.
 */
const authRateLimitDisabled = config.e2eDisableAuthRateLimit;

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
    return `phone:${normalizePhone(raw)}`;
  },
  message: { error: "Too many authentication attempts, please try again later" },
  skip: (req) =>
    authRateLimitDisabled ||
    !(req.body && typeof req.body === "object" && typeof req.body.phone === "string" && req.body.phone.trim()),
});

// Password sign-in (design note password-sign-in.md case 1): one address may ask for at most 20 WhatsApp codes a
// day, across all phones, so a script cannot spread code pumping over many numbers. In memory per API instance.
export const otpSendDailyIpLimit = rateLimit({
  windowMs: 24 * 60 * 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Rate limit exceeded", reason: "rate_limit_ip_day" },
  // The fixed test phones (outside production only) do not count, so a day of local test runs is not locked out.
  skip: (req) =>
    authRateLimitDisabled ||
    (req.body && typeof req.body === "object" && typeof req.body.phone === "string" && isBypassPhone(req.body.phone)),
});

// SEC-004: Rate limit for order creation (10 req/min per IP)
export const orderRateLimit = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many order requests, please try again later" },
});

// SEC-007: Strict rate limit for coupon validation (5 req/min per IP)
export const couponValidateRateLimit = rateLimit({
  windowMs: 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many coupon validation attempts, please try again later" },
});
