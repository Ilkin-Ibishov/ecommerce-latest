import { findAuthUserIdByEmail, phoneAuthEmail } from "../lib/phone-auth";
import { storeIdOf } from "../lib/store-scope";
import { Router } from "express";
import { timingSafeEqual } from "crypto";
import { z } from "zod";
import { storeDb } from "../lib/store-db";
import { normalizePhone, validateAzPhone, isBypassPhone } from "../lib/otp";
import { config } from "../lib/config";

const router = Router();

const BootstrapAdminBodySchema = z.object({
  phone: z.string().optional(),
  name: z.string().optional(),
  secret: z.string().optional(),
});

// POST /bootstrap/admin
// Creates the very first admin account. Disabled once any admin exists.
// Always requires BOOTSTRAP_SECRET env var to match body.secret (or x-bootstrap-secret header)
// and fails closed when BOOTSTRAP_SECRET is unset.
router.post("/bootstrap/admin", async (req, res): Promise<void> => {
  // Fail-closed: verify BOOTSTRAP_SECRET before any body schema validation so
  // unauthenticated callers always get 403 rather than a 400 schema oracle.
  const bootstrapSecret = config.bootstrapSecret;
  if (!bootstrapSecret) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  // Only the secret is read here, so a bad body still gets 403 and not a schema error.
  const secretField = BootstrapAdminBodySchema.pick({ secret: true }).safeParse(req.body ?? {});
  const providedSecret =
    req.get("x-bootstrap-secret") ||
    (secretField.success ? secretField.data.secret ?? "" : "");

  // Constant-time comparison to prevent timing attacks
  const secretBuffer = Buffer.from(bootstrapSecret, "utf8");
  const providedBuffer = Buffer.from(providedSecret, "utf8");

  if (
    secretBuffer.length !== providedBuffer.length ||
    !timingSafeEqual(secretBuffer, providedBuffer)
  ) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const parsed = BootstrapAdminBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_request" });
    return;
  }
  const { phone, name } = parsed.data;
  const admin = storeDb(req);
  // The admin is created in the store the request is for: the "no admin yet" check above is scoped to it.
  const storeId = storeIdOf(req);

  if (!phone?.trim()) {
    res.status(400).json({ error: "phone is required" });
    return;
  }

  // Safety check: refuse if any admin already exists
  const { data: existing, error: checkErr } = await admin
    .from("users")
    .select("id")
    .eq("role", "admin")
    .limit(1);

  if (checkErr) {
    req.log.error({ error: checkErr }, "Failed to check existing admins during bootstrap");
    res.status(500).json({ error: "bootstrap_check_failed" });
    return;
  }

  if (existing && existing.length > 0) {
    res.status(403).json({ error: "bootstrap_disabled" });
    return;
  }

  // Same phone rules as the staff routes: canonical form, a valid Azerbaijan number, never a test
  // phone (those accept a fixed code; one must not hold a role).
  const normalizedPhone = normalizePhone(phone.trim());
  if (!validateAzPhone(normalizedPhone)) {
    res.status(400).json({ error: "invalid_phone" });
    return;
  }
  if (isBypassPhone(normalizedPhone)) {
    res.status(400).json({ error: "phone_reserved" });
    return;
  }
  const fullName = name?.trim() || "Admin";

  let userId: string;
  const { data: authData, error: authErr } = await admin.raw.auth.admin.createUser({
    email: phoneAuthEmail(normalizedPhone, storeId),
    email_confirm: true,
    app_metadata: { store_id: storeId },
    user_metadata: { full_name: fullName },
  });
  if (authErr) {
    // The auth user may already exist: find it by its internal address.
    const { id: foundId, error: findErr } = await findAuthUserIdByEmail(
      admin.raw,
      phoneAuthEmail(normalizedPhone, storeId),
    );
    if (findErr || !foundId) {
      req.log.warn({ err: authErr }, "bootstrap: could not create auth user");
      res.status(400).json({ error: "Could not create admin user" });
      return;
    }
    userId = foundId;
  } else {
    userId = authData.user.id;
  }

  // Profile first (the auth trigger may have created it), then the role through the one writer of
  // roles, which also writes the audit line. The new admin is the actor of their own bootstrap.
  const { error: profileErr } = await admin
    .from("users")
    .upsert({ id: userId, store_id: storeId, phone: normalizedPhone, full_name: fullName, email: null }, { onConflict: "id" });
  if (profileErr) {
    res.status(500).json({ error: "profile_write_failed" });
    return;
  }
  const { error: roleErr } = await admin.rpc("set_user_role", { p_actor: userId, p_user: userId, p_role: "admin" });
  if (roleErr) {
    res.status(500).json({ error: "role_write_failed" });
    return;
  }

  res.json({ ok: true, message: authErr ? "Existing user promoted to admin." : "Admin account created. You can now sign in." });
});

// GET /bootstrap/status — returns whether bootstrap is still available
router.get("/bootstrap/status", async (req, res): Promise<void> => {
  const admin = storeDb(req);
  const { data, error } = await admin
    .from("users")
    .select("id")
    .eq("role", "admin")
    .limit(1);

  if (error) {
    req.log.error({ error }, "Failed to check bootstrap status");
    res.status(500).json({ error: "bootstrap_status_failed" });
    return;
  }
  res.json({ available: !data || data.length === 0 });
});

export default router;
