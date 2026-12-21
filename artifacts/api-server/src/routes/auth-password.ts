import { Router } from "express";
import { PasswordLoginBody } from "@workspace/api-zod";

import { normalizePhone, validateAzPhone } from "../lib/otp";
import { resolveRequestStore } from "../lib/request-store";
import { accountKeys, findStoreUserDetailed, issueSessionDetailed } from "../lib/auth-session";
import { dummyVerify, hashPassword, needsRehash, PASSWORD_MAX, verifyPassword } from "../lib/password";
import {
  loginBlockedUntil,
  passwordHashFor,
  recordAuthEvent,
  recordLoginResult,
  savePasswordHash,
} from "../lib/auth-security";
import { authRateLimit, authPhoneRateLimit } from "../middlewares/rateLimits";
import { ipBlockGuard } from "../middlewares/ip-block";
import { reportRequestError } from "../lib/observability";

/**
 * Phone and password sign-in (design note password-sign-in.md §2). A wrong phone, a wrong password and an
 * account without a password all answer the same 401 after the same amount of hashing work, so the answer
 * does not tell whether a phone has an account. Five wrong passwords for one phone in a store start a wait.
 */
const router = Router();

const secondsUntil = (when: Date): number => Math.max(1, Math.ceil((when.getTime() - Date.now()) / 1000));

router.post("/auth/password/login", authRateLimit, authPhoneRateLimit, ipBlockGuard, async (req, res): Promise<void> => {
  const parsed = PasswordLoginBody.safeParse(req.body);
  if (!parsed.success || !validateAzPhone(normalizePhone(parsed.data.phone))) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }
  const phone = normalizePhone(parsed.data.phone);
  const { password } = parsed.data;

  const store = await resolveRequestStore(req);
  if (!store) {
    res.status(404).json({ error: "store_not_found" });
    return;
  }
  const storeId = store.storeId;

  try {
    const blockedUntil = await loginBlockedUntil(storeId, phone);
    if (blockedUntil && blockedUntil.getTime() > Date.now()) {
      await recordAuthEvent(req.log, storeId, "password_login_throttled", { ip: req.ip });
      res.status(429).json({ error: "too_many_attempts", retry_after: secondsUntil(blockedUntil) });
      return;
    }

    const { user, error: userErr } = await findStoreUserDetailed(storeId, phone);
    if (userErr) {
      req.log.error({ err: userErr }, "Failed to look up store user");
      reportRequestError(req, userErr, "Sign-in failed");
      res.status(500).json({ error: "Sign-in failed" });
      return;
    }
    const stored = user ? await passwordHashFor(storeId, user.id) : null;
    const ok = stored !== null && password.length <= PASSWORD_MAX && (await verifyPassword(password, stored));
    if (stored === null) await dummyVerify(password);

    if (!ok || !user) {
      const waitUntil = await recordLoginResult(storeId, phone, false);
      await recordAuthEvent(req.log, storeId, "password_login_failed", { userId: user?.id ?? null, ip: req.ip });
      req.log.info({ event: "password_login", store_id: storeId, ok: false }, "password_login");
      const waiting = waitUntil && waitUntil.getTime() > Date.now();
      res.status(401).json(waiting
        ? { error: "invalid_credentials", retry_after: secondsUntil(waitUntil) }
        : { error: "invalid_credentials" });
      return;
    }

    await recordLoginResult(storeId, phone, true);
    if (needsRehash(stored)) {
      // Older cost settings: store the hash again with today's settings. A failure here never blocks the sign-in.
      await savePasswordHash(storeId, user.id, await hashPassword(password)).catch((err: unknown) =>
        req.log.warn({ err }, "password rehash failed"));
    }

    req.authUser = { id: user.id };
    const sessionOutcome = await issueSessionDetailed(req.log, user.id, accountKeys(storeId, phone).email);
    if (!sessionOutcome.ok) {
      reportRequestError(req, sessionOutcome.error, "Session creation failed");
      res.status(500).json({ error: "Session creation failed" });
      return;
    }
    const session = sessionOutcome.tokens;
    await recordAuthEvent(req.log, storeId, "password_login_ok", { userId: user.id, ip: req.ip });
    req.log.info({ event: "password_login", store_id: storeId, ok: true }, "password_login");
    res.json({ success: true, isNew: false, has_password: true, ...session });
  } catch (err) {
    req.log.error({ err }, "password sign-in failed");
    reportRequestError(req, err, "Sign-in failed");
    res.status(500).json({ error: "Sign-in failed" });
  }
});

export default router;
