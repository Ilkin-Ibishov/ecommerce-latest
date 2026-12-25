import { Router } from "express";
import { RequestOtpBody, VerifyOtpBody } from "@workspace/api-zod";

import { validateAzPhone, isAzMobile, requestOTP, verifyOTP, normalizePhone } from "../lib/otp";
import { resolveRequestStore } from "../lib/request-store";
import { sendWhatsAppOTP } from "../lib/whatsapp";
import { findOrCreateStoreUser, issueSessionDetailed } from "../lib/auth-session";
import { passwordProblem } from "../lib/password";
import { recordAuthEvent } from "../lib/auth-security";
import { applyNewPassword, readHasPassword } from "../lib/password-change";
import { authRateLimit, authPhoneRateLimit } from "../middlewares/rateLimits";
import { ipBlockGuard } from "../middlewares/ip-block";
import { ipCodeGateApplies, passIpCodeGate } from "../lib/ip-block";
import { reportRequestError } from "../lib/observability";
import { captureServerEvent } from "../lib/posthog";
import { getAdminSupabase } from "../lib/supabase";

const router = Router();

const RequestOtpSchema = RequestOtpBody;

const VerifyOtpSchema = VerifyOtpBody;

// ─── OTP Request ──────────────────────────────────────────────────────────────
router.post("/auth/otp/request", authRateLimit, authPhoneRateLimit, ipBlockGuard, async (req, res) => {
  const parsed = RequestOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Phone number is required" });
  }
  const { phone } = parsed.data;
  if (!validateAzPhone(phone)) {
    return res.status(400).json({ error: "Invalid Azerbaijan phone number format" });
  }
  // Codes go only to Azerbaijani mobile numbers (design note password-sign-in.md, case 1).
  if (!isAzMobile(phone)) {
    return res.status(400).json({ error: "Invalid Azerbaijan phone number format", reason: "not_mobile" });
  }
  const store = await resolveRequestStore(req);
  if (!store) return res.status(404).json({ error: "store_not_found" });
  if (ipCodeGateApplies(phone) && !(await passIpCodeGate(req.log, store.storeId, req.ip))) {
    return res.status(403).json({ error: "ip_blocked", reason: "ip_blocked" });
  }
  const issued = await requestOTP(store.storeId, phone);
  req.log.info({ event: "otp_request", store_id: store.storeId, allowed: issued.allowed, reason: issued.reason }, "otp_request");
  if (!issued.allowed || !issued.code) {
    captureServerEvent({
      distinctId: `store:${store.storeId}`,
      storeId: store.storeId,
      event: "otp_failed",
      properties: { stage: "request", ...(issued.reason ? { reason: issued.reason } : {}) },
    });
    if (issued.reason === "cooldown") {
      return res.status(429).json({
        error: "Rate limit exceeded",
        reason: issued.reason,
        retry_after: issued.retryAfterSeconds ?? 60,
      });
    }
    if (issued.reason === "rate_limit_day" || issued.reason === "rate_limit_hour") {
      let shopPhone = "";
      try {
        const { data: settings } = await (getAdminSupabase(store.storeId) as any)
          .from("site_settings")
          .select("contact")
          .eq("store_id", store.storeId)
          .maybeSingle();
        shopPhone = String(settings?.contact?.phone ?? "").trim();
      } catch {
        shopPhone = "";
      }
      return res.status(429).json({
        error: "Rate limit exceeded",
        reason: issued.reason,
        ...(shopPhone ? { shop_phone: shopPhone } : {}),
      });
    }
    return res.status(429).json({ error: "Rate limit exceeded", reason: issued.reason });
  }
  const sent = await sendWhatsAppOTP(store.storeId, phone, issued.code);
  if (!sent.ok) {
    const reason = sent.error === "messaging_unavailable" ? "messaging_unavailable" : "delivery_failed";
    captureServerEvent({
      distinctId: `store:${store.storeId}`,
      storeId: store.storeId,
      event: "otp_failed",
      properties: { stage: "request", reason },
    });
    if (sent.error === "messaging_unavailable") {
      return res.status(503).json({ error: "messaging_unavailable" });
    }
    return res.json({ success: true });
  }
  captureServerEvent({ distinctId: `store:${store.storeId}`, storeId: store.storeId, event: "otp_requested" });
  return res.json({ success: true });
});

// ─── OTP Verify ───────────────────────────────────────────────────────────────
// A correct code signs the user in. With new_password it also sets or replaces the password (sign-up, first
// sign-in, "forgot password"): the strength check runs before the code is used, so a weak password never burns it.
router.post("/auth/otp/verify", authRateLimit, authPhoneRateLimit, ipBlockGuard, async (req, res): Promise<void> => {
  const parsed = VerifyOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    // A missing, null or empty phone or code keeps its own answer; any other bad value reads as a wrong code.
    const missing = parsed.error.issues.some((i) => i.path.length === 0
      || ((i.path[0] === "phone" || i.path[0] === "code")
        && (i.code === "too_small" || (i.code === "invalid_type" && (i.received === "undefined" || i.received === "null")))));
    const badPassword = parsed.error.issues.some((i) => i.path[0] === "new_password");
    res.status(400).json(missing ? { error: "Phone and code are required" }
      : badPassword ? { error: "weak_password", reason: "too_long" }
        : { error: "Verification failed", reason: "invalid_code" });
    return;
  }
  const { phone, code, new_password: newPassword } = parsed.data;

  if (newPassword !== undefined) {
    const problem = passwordProblem(newPassword, normalizePhone(phone));
    if (problem) {
      res.status(400).json({ error: "weak_password", reason: problem });
      return;
    }
  }

  const store = await resolveRequestStore(req);
  if (!store) {
    res.status(404).json({ error: "store_not_found" });
    return;
  }
  const storeId = store.storeId;

  // 1. Verify against our custom OTP table (keyed by store + phone)
  const result = await verifyOTP(storeId, phone, code);
  req.log.info({ event: "otp_verify", store_id: storeId, valid: result.valid, reason: result.reason }, "otp_verify");
  if (!result.valid) {
    captureServerEvent({
      distinctId: `store:${storeId}`,
      storeId,
      event: "otp_failed",
      properties: { stage: "verify", ...(result.reason ? { reason: result.reason } : {}) },
    });
    res.status(400).json({ error: "Verification failed", reason: result.reason });
    return;
  }

  // 2. Find or create the store's user for this phone.
  const user = await findOrCreateStoreUser(req.log, storeId, phone);
  if (!user) {
    reportRequestError(req, new Error("Failed to find or create store user"), "Session creation failed");
    res.status(500).json({ error: "Session creation failed" });
    return;
  }

  // 3. Set or replace the password first, so ending the old sessions never ends the one issued below.
  let hasPassword: boolean | undefined;
  if (newPassword !== undefined) {
    const changed = await applyNewPassword(req.log, { storeId, userId: user.userId, phone: user.phone, password: newPassword, ip: req.ip });
    if (!changed.ok) {
      reportRequestError(req, new Error("Failed to apply new password"), "Session creation failed");
      res.status(500).json({ error: "Session creation failed" });
      return;
    }
    hasPassword = true;
  } else {
    hasPassword = await readHasPassword(req.log, storeId, user.userId);
    // #536 (rbac-v1 §12.2 A4, S46): a team member who has a password signs in with it; a code alone sets a new one.
    if (hasPassword && (await isTeamMember(storeId, user.userId))) {
      res.status(400).json({ error: "password_required" });
      return;
    }
    await recordAuthEvent(req.log, storeId, "otp_login", { userId: user.userId, ip: req.ip });
  }

  // 4. Issue a session.
  req.authUser = { id: user.userId };
  const sessionOutcome = await issueSessionDetailed(req.log, user.userId, user.email);
  if (!sessionOutcome.ok) {
    reportRequestError(req, sessionOutcome.error, "Session creation failed");
    res.status(500).json({ error: "Session creation failed" });
    return;
  }
  const session = sessionOutcome.tokens;

  res.json({
    success: true,
    isNew: user.isNew,
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    ...(hasPassword === undefined ? {} : { has_password: hasPassword }),
  });
});

/** True for the owner, a seller or a courier of this store (the roles that use the admin or courier screens). */
async function isTeamMember(storeId: string, userId: string): Promise<boolean> {
  const { data, error } = await getAdminSupabase(storeId)
    .from("users")
    .select("role")
    .eq("store_id", storeId)
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data?.role === "admin" || data?.role === "staff" || data?.role === "courier";
}

// ─── Sign Out ─────────────────────────────────────────────────────────────────
router.post("/auth/signout", (_req, res): void => {
  res.json({ success: true });
});

export default router;
