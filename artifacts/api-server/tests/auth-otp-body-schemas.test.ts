// Pins the OTP request/verify body rules now that they come from the generated zod bodies (#139).
import { it, expect } from "vitest";
import { RequestOtpBody, VerifyOtpBody } from "@workspace/api-zod";

it("request body needs a non-empty phone", () => {
  expect(RequestOtpBody.safeParse({ phone: "" }).success).toBe(false);
  expect(RequestOtpBody.safeParse({ phone: "+994501234567" }).success).toBe(true);
});

it("verify body needs a six digit code", () => {
  expect(VerifyOtpBody.safeParse({ phone: "+994501234567", code: "12345" }).success).toBe(false);
  expect(VerifyOtpBody.safeParse({ phone: "+994501234567", code: "12a456" }).success).toBe(false);
  expect(VerifyOtpBody.safeParse({ phone: "+994501234567", code: "123456" }).success).toBe(true);
});
