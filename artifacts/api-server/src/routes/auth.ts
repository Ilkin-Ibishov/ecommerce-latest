import { Router } from "express";
import { RequestOtpBody, VerifyOtpBody } from "@workspace/api-zod";

import { getAdminSupabase, getSupabase } from "../lib/supabase";
import { validateAzPhone, requestOTP, verifyOTP, normalizePhone } from "../lib/otp";
import { phoneAuthEmail } from "../lib/phone-auth";
import { resolveRequestStore } from "../lib/request-store";
import { sendWhatsAppOTP } from "../lib/whatsapp";
import { authRateLimit, authPhoneRateLimit } from "../middlewares/rateLimits";

const router = Router();

const RequestOtpSchema = RequestOtpBody;

const VerifyOtpSchema = VerifyOtpBody;

// ─── OTP Request ──────────────────────────────────────────────────────────────
router.post("/auth/otp/request", authRateLimit, authPhoneRateLimit, async (req, res) => {
  const parsed = RequestOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Phone number is required" });
  }
  const { phone } = parsed.data;
  if (!validateAzPhone(phone)) {
    return res.status(400).json({ error: "Invalid Azerbaijan phone number format" });
  }
  const store = await resolveRequestStore(req);
  if (!store) return res.status(404).json({ error: "store_not_found" });
  const issued = await requestOTP(store.storeId, phone);
  req.log.info({ event: "otp_request", store_id: store.storeId, allowed: issued.allowed, reason: issued.reason }, "otp_request");
  if (!issued.allowed || !issued.code) {
    return res.status(429).json({ error: "Rate limit exceeded", reason: issued.reason });
  }
  const sent = await sendWhatsAppOTP(store.storeId, phone, issued.code);
  if (!sent.ok && sent.error === "messaging_unavailable") {
    return res.status(503).json({ error: "messaging_unavailable" });
  }
  return res.json({ success: true });
});

// ─── OTP Verify ───────────────────────────────────────────────────────────────
router.post("/auth/otp/verify", authRateLimit, authPhoneRateLimit, async (req, res): Promise<void> => {
  const parsed = VerifyOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    // A missing, null or empty phone or code keeps its own answer; any other bad value reads as a wrong code.
    const missing = parsed.error.issues.some((i) => i.path.length === 0
      || ((i.path[0] === "phone" || i.path[0] === "code")
        && (i.code === "too_small" || (i.code === "invalid_type" && (i.received === "undefined" || i.received === "null")))));
    res.status(400).json(missing ? { error: "Phone and code are required" } : { error: "Verification failed", reason: "invalid_code" });
    return;
  }
  const { phone, code } = parsed.data;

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
    res.status(400).json({ error: "Verification failed", reason: result.reason });
    return;
  }

  const admin = getAdminSupabase();

  // Canonical phone used consistently for the public.users lookup, the Auth
  // createUser/upsert writes, and the recovery match — so a
  // stored-vs-queried format difference can no longer cause a false miss.
  const normalizedPhone = normalizePhone(phone);
  // Supabase Auth stores phones WITHOUT the leading "+" (e.g. "994550000001").
  const authPhone = normalizedPhone.replace(/^\+/, "");
  // Auth users carry no phone (it is unique per project, so one number could not
  // exist in two stores). Their internal address includes the store id instead.
  const tempEmail = phoneAuthEmail(authPhone, storeId);

  // 2. Find or create the Supabase Auth user
  let userId: string;
  let isNew = false;

  const { data: existingRow } = await (admin as any)
    .from("users")
    .select("id")
    .eq("store_id", storeId)
    .eq("phone", normalizedPhone)
    .maybeSingle();

  if (existingRow) {
    userId = existingRow.id;
  } else {
    // Create the user in Supabase Auth with phone confirmed
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: tempEmail,
      email_confirm: true,
      // Only the server writes app_metadata; handle_new_user reads the store here.
      app_metadata: { store_id: storeId },
    });

    if (createErr) {
      // User might already exist in auth but not in public.users (or stored under legacy phone).
      let foundUserId: string | null = null;
      const rpcFn = (admin as unknown as { rpc?: unknown }).rpc;
      if (typeof rpcFn === "function") {
        const { data: rpcId, error: rpcErr } = await (admin as any).rpc("find_auth_user_id_by_email", {
          p_email: tempEmail,
        });
        if (!rpcErr) {
          if (typeof rpcId === "string" && rpcId) {
            foundUserId = rpcId;
          } else {
            req.log.error({ err: createErr }, "[OTP Verify] could not create or find auth user");
            res.status(500).json({ error: "Session creation failed" });
            return;
          }
        } else {
          req.log.warn({ err: rpcErr }, "[OTP Verify] find_auth_user_id_by_email failed, falling back to listUsers");
        }
      }

      if (!foundUserId) {
        for (let page = 1; page <= 100; page++) {
          const { data: listData, error: listErr } = await admin.auth.admin.listUsers({
            page,
            perPage: 1000,
          });
          if (listErr || !listData?.users) {
            req.log.error({ err: listErr }, "[OTP Verify] listUsers recovery failed");
            res.status(500).json({ error: "Session creation failed" });
            return;
          }
          // Same rule as find_auth_user_id_by_email (S16 review A2): only a user the server created for this
          // store (app_metadata names it) is adopted, never one made through the public sign-up API.
          const match = listData.users.find(
            (u) => u.email === tempEmail && (u.app_metadata as { store_id?: unknown } | undefined)?.store_id === storeId,
          );
          if (match) {
            foundUserId = match.id;
            break;
          }
          if (listData.users.length < 1000) break;
        }
      }

      if (!foundUserId) {
        req.log.error({ err: createErr }, "[OTP Verify] could not create or find auth user");
            res.status(500).json({ error: "Session creation failed" });
        return;
      }
      userId = foundUserId;
    } else {
      userId = created.user.id;
      isNew = true;
    }

    // Ensure public.users row exists. No `role` here: a new row gets the column
    // default ('customer'), and an existing row stored under a legacy phone format
    // (which the lookup above misses) must keep its staff/admin role.
    const { error: upsertErr } = await (admin as any).from("users").upsert({
      id: userId,
      store_id: storeId,
      phone: normalizedPhone,
      email: null, // the internal Auth address is not a contact address
    }, { onConflict: "id" });
    if (upsertErr) {
      req.log.error({ err: upsertErr }, "[OTP Verify] users upsert failed");
      res.status(500).json({ error: "Session creation failed" });
      return;
    }
  }

  // 3. Issue a session token without any stored password. The server asks Auth for a
  //    single-use magic-link token for this user's internal address (no mail is sent), then
  //    redeems it with the anon client to get a real access/refresh pair. No secret is shared
  //    across users or stores, so there is no master key to leak.
  const { error: updateErr } = await admin.auth.admin.updateUserById(userId, {
    email: tempEmail,
    email_confirm: true,
  });

  if (updateErr) {
    req.log.error({ err: updateErr }, "[OTP Verify] updateUser for session failed");
    res.status(500).json({ error: "Session creation failed" });
    return;
  }

  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: tempEmail,
  });
  const tokenHash = linkData?.properties?.hashed_token;
  if (linkErr || !tokenHash) {
    req.log.error({ err: linkErr }, "[OTP Verify] generateLink failed");
    res.status(500).json({ error: "Session creation failed" });
    return;
  }

  const anonClient = getSupabase();
  const { data: signInData, error: signInErr } = await anonClient.auth.verifyOtp({
    token_hash: tokenHash,
    type: "magiclink",
  });

  if (signInErr || !signInData.session) {
    req.log.error({ err: signInErr }, "[OTP Verify] verifyOtp failed");
    res.status(500).json({ error: "Session creation failed" });
    return;
  }

  res.json({
    success: true,
    isNew,
    access_token: signInData.session.access_token,
    refresh_token: signInData.session.refresh_token,
  });
});

// ─── Sign Out ─────────────────────────────────────────────────────────────────
router.post("/auth/signout", (_req, res): void => {
  res.json({ success: true });
});

export default router;
