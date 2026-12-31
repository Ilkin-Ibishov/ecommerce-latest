import { Router, type IRouter } from "express";
import { CreateSignupBody, RequestSignupOtpBody } from "@workspace/api-zod";
import { getAdminSupabase } from "../lib/supabase";
import { PLATFORM_SCOPE } from "../lib/service-scope";
import { validateAzPhone, isAzMobile, requestOTP, verifyOTP } from "../lib/otp";
import { DEFAULT_STORE_ID as PLATFORM_OTP_STORE_ID } from "../lib/request-store";
import { sendWhatsAppOTP } from "../lib/whatsapp";
import { authRateLimit, authPhoneRateLimit } from "../middlewares/rateLimits";
import { ipBlockGuard } from "../middlewares/ip-block";
import { ipCodeGateApplies, passIpCodeGate } from "../lib/ip-block";
import { runProvisioning } from "../lib/platform/provision";
import { buildSteps } from "../lib/platform/provision-steps";
import { trialEndsAt } from "../lib/trial";
import { cleanOwnerName, normalizeSlug, slugProblem, TERMS_VERSION } from "../lib/signup-rules";
import { config } from "../lib/config";
import { reportRequestError } from "../lib/observability";
import { captureServerEvent } from "../lib/posthog";

const router: IRouter = Router();

// Sign-up verifies a phone before any store exists. Because otp_requests.store_id is NOT NULL
// (FK to stores), codes sit under PLATFORM_OTP_STORE_ID with a dedicated "signup" phone namespace
// so they cannot verify store #1 sign-ins (and vice versa), and are sent via the platform WhatsApp
// sender (storeId=null) rather than store #1's sender name or credentials.
const SIGNUP_OTP_NAMESPACE = "signup";

/**
 * Self-serve sign-up, "reserve now, admin later" (design note platform-landing-signup §3).
 * Creates a stores row (provisioning), its subdomain and a store_signups row.
 * It creates no users row and no admin role, so it grants no access to any data.
 */

async function slugTaken(slug: string): Promise<boolean> {
  const { data } = await (getAdminSupabase(PLATFORM_SCOPE) as any).from("stores").select("id").eq("slug", slug).maybeSingle();
  return Boolean(data);
}

router.get("/public/signup/slug-check", authRateLimit, async (req, res): Promise<void> => {
  const slug = normalizeSlug(req.query.slug);
  const problem = slugProblem(slug);
  if (problem) {
    res.json({ available: false, reason: problem });
    return;
  }
  res.json((await slugTaken(slug)) ? { available: false, reason: "taken" } : { available: true });
});

/** Same answers the checks gave before the schema: bad fields first, then the slug, then the terms. */
function signupInputError(issues: ReadonlyArray<{ path: ReadonlyArray<string | number> }>): Record<string, string> {
  const fields = new Set(issues.map((i) => String(i.path[0] ?? "")));
  if (["", "phone", "code", "name"].some((f) => fields.has(f))) return { error: "Invalid input" };
  if (fields.has("slug")) return { error: "Invalid slug", reason: "invalid" };
  return { error: "Terms must be accepted", reason: "terms_required" };
}

router.post("/public/signup/otp", authRateLimit, authPhoneRateLimit, ipBlockGuard, async (req, res): Promise<void> => {
  const parsed = RequestSignupOtpBody.safeParse(req.body);
  const phone = parsed.success ? parsed.data.phone : "";
  // Codes go only to Azerbaijani mobile numbers (design note password-sign-in.md, case 1).
  if (!parsed.success || !validateAzPhone(phone) || !isAzMobile(phone)) {
    res.status(400).json({ error: "Invalid Azerbaijan phone number format" });
    return;
  }
  const { data: existing } = await (getAdminSupabase(PLATFORM_SCOPE) as any)
    .from("store_signups").select("id").eq("phone", phone).maybeSingle();
  if (existing) {
    res.status(409).json({ error: "Phone already used", reason: "phone_used" });
    return;
  }
  if (ipCodeGateApplies(phone) && !(await passIpCodeGate(req.log, PLATFORM_OTP_STORE_ID, req.ip))) {
    res.status(403).json({ error: "ip_blocked", reason: "ip_blocked" });
    return;
  }
  // Atomic cooldown and hourly cap (request_otp_code), isolated under the "signup" namespace.
  const issued = await requestOTP(PLATFORM_OTP_STORE_ID, phone, SIGNUP_OTP_NAMESPACE);
  if (!issued.allowed || !issued.code) {
    res.status(429).json({ error: "Rate limit exceeded", reason: issued.reason });
    return;
  }
  const sent = await sendWhatsAppOTP(null, phone, issued.code);
  if (sent && !sent.ok && sent.error === "messaging_unavailable") {
    res.status(503).json({ error: "messaging_unavailable" });
    return;
  }
  res.json({ success: true });
});

router.post("/public/signup", authRateLimit, authPhoneRateLimit, ipBlockGuard, async (req, res): Promise<void> => {
  const domain = config.platformDomain?.trim().toLowerCase();
  if (!domain) {
    res.status(503).json({ error: "Sign-up is not configured" });
    return;
  }
  const parsed = CreateSignupBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json(signupInputError(parsed.error.issues));
    return;
  }
  const { phone, code, accepted_terms } = parsed.data;
  const slug = normalizeSlug(parsed.data.slug);
  const ownerName = cleanOwnerName(parsed.data.name);
  if (!validateAzPhone(phone) || !ownerName) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const problem = slugProblem(slug);
  if (problem) {
    res.status(400).json({ error: "Invalid slug", reason: problem });
    return;
  }
  // Checked before the code is consumed, so a missing tick does not burn the owner's OTP.
  if (accepted_terms !== true) {
    res.status(400).json({ error: "Terms must be accepted", reason: "terms_required" });
    return;
  }

  const otp = await verifyOTP(PLATFORM_OTP_STORE_ID, phone, code, SIGNUP_OTP_NAMESPACE);
  if (!otp.valid) {
    res.status(400).json({ error: "Verification failed", reason: otp.reason });
    return;
  }

  const admin = getAdminSupabase(PLATFORM_SCOPE) as any;
  const { data: store, error: storeErr } = await admin
    .from("stores").insert({ slug, status: "provisioning", trial_ends_at: trialEndsAt(new Date()).toISOString() }).select("id").single();
  if (storeErr || !store) {
    if (storeErr?.code === "23505") {
      res.status(409).json({ error: "Slug taken", reason: "taken" });
      return;
    }
    req.log.error({ error: storeErr }, "signup: store insert failed");
    reportRequestError(req, storeErr ?? new Error("Store insert returned no data"), "signup: store insert failed");
    res.status(500).json({ error: "Sign-up failed" });
    return;
  }

  const hostname = `${slug}.${domain}`;
  const { error: domErr } = await admin
    .from("store_domains")
    .insert({ store_id: store.id, hostname, is_primary: true, verified_at: new Date().toISOString() });
  const { error: sigErr } = domErr
    ? { error: null }
    : await admin.from("store_signups").insert({ store_id: store.id, phone, owner_name: ownerName, terms_accepted_at: new Date().toISOString(), terms_version: TERMS_VERSION });

  if (domErr || sigErr) {
    await admin.from("stores").delete().eq("id", store.id); // cascades to the domain row
    if (sigErr?.code === "23505") {
      res.status(409).json({ error: "Phone already used", reason: "phone_used" });
      return;
    }
    req.log.error({ error: domErr ?? sigErr }, "signup: reservation failed");
    reportRequestError(req, domErr ?? sigErr, "signup: reservation failed");
    res.status(500).json({ error: "Sign-up failed" });
    return;
  }

  // Self-serve activation (design note self-serve-signup-pricing §2). Off unless MULTI_TENANT_ACTIVATION=1.
  // A failed step leaves the reservation intact and rerunnable, so the owner still gets a 201.
  let status: "active" | "provisioning" = "provisioning";
  if (config.multiTenantActivation) {
    try {
      const result = await runProvisioning(buildSteps(store.id), { activationEnabled: true });
      if (result.failed) req.log.error({ storeId: store.id, failed: result.failed }, "signup: activation failed");
      else status = "active";
    } catch (e) {
      req.log.error({ storeId: store.id, error: e }, "signup: activation threw");
    }
  }

  captureServerEvent({
    distinctId: `store:${store.id}`,
    event: "store_signed_up",
    storeId: store.id,
    properties: { slug, status },
  });

  res.status(201).json({ slug, hostname, status });
});

export default router;
