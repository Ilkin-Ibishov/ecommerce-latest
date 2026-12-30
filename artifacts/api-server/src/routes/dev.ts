import { Router } from "express";
import { RequestOtpBody } from "@workspace/api-zod";
import { randomInt } from "crypto";
import { resolveRequestStore } from "../lib/request-store";
import { devInjectOTP, devGetLastOTP, validateAzPhone } from "../lib/otp";

const router = Router();

// ─── Dev/Test only routes ──────────────────────────────────────────────────────
// These endpoints are ONLY registered outside production (`!config.isProductionRuntime`).
// They allow the test suite to drive OTP auth without WhatsApp.

// POST /dev/mock-otp
// Body: { phone: string }
// Response: { code: string }  — the 6-digit OTP code ready to be verified
// The code is stored for the request's store (X-Store-Host, else the first store), the store that
// POST /auth/otp/verify then checks, so a test can sign a user in to a store of its own.
router.post("/dev/mock-otp", async (req, res) => {
  const parsed = RequestOtpBody.safeParse(req.body);
  const phone = parsed.success ? parsed.data.phone : "";
  if (!phone || !validateAzPhone(phone)) {
    return res.status(400).json({ error: "Valid Azerbaijan phone required (+994XXXXXXXXX)" });
  }
  const code = String(randomInt(100000, 999999));
  const store = await resolveRequestStore(req);
  if (!store) {
    return res.status(400).json({ error: "Store host required" });
  }
  const storeId = store.storeId;
  devInjectOTP(storeId, phone, code);
  console.log(`[DEV mock-otp] ${phone} → ${code}`);
  return res.json({ code, phone });
});

// GET /dev/last-otp?phone=+994XXXXXXXXX
// Returns the plaintext OTP code last generated for a phone number.
// Used by the test suite to retrieve the code after clicking "Send Code" in the UI.
router.get("/dev/last-otp", async (req, res) => {
  const { phone } = req.query as { phone?: string };
  if (!phone || !validateAzPhone(phone)) {
    return res.status(400).json({ error: "Valid Azerbaijan phone required (+994XXXXXXXXX)" });
  }
  const store = await resolveRequestStore(req);
  if (!store) {
    return res.status(400).json({ error: "Store host required" });
  }
  const code = devGetLastOTP(store.storeId, phone);
  if (!code) {
    return res.status(404).json({ error: "No active OTP found for this phone" });
  }
  return res.json({ code, phone });
});

export default router;
